import { and, count, desc, eq, gte, isNull, lte, sql, type SQL } from 'drizzle-orm';
import {
  customers,
  db,
  proposals,
  quotationNegotiationEvents,
  quotationNegotiations,
  quotationRevisions,
  quotations,
  saleOrders,
  users,
} from '../db';

export interface CommercialRange {
  dateFrom?: string;
  dateTo?: string;
  customerId?: string;
}

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0);

/* ------------------------------------------------------------------ */
/* §27 Commercial pipeline                                             */
/* ------------------------------------------------------------------ */

/**
 * Proposals → Quotations → Negotiations → Accepted → Sale Orders, with the
 * value sitting at each stage.
 *
 * Each stage counts the documents that *reached* it, not those currently
 * parked there: a quotation that has already become an order still counts as
 * a quotation raised. Counting only current state would make every stage
 * shrink as deals progressed, which reads like a collapsing pipeline when
 * business is in fact going well.
 */
export async function getCommercialPipeline(tenantId: string, range: CommercialRange) {
  const proposalConditions: SQL[] = [eq(proposals.tenantId, tenantId), isNull(proposals.deletedAt)];
  if (range.dateFrom) proposalConditions.push(gte(proposals.proposalDate, new Date(range.dateFrom)));
  if (range.dateTo) proposalConditions.push(lte(proposals.proposalDate, new Date(`${range.dateTo}T23:59:59.999Z`)));
  if (range.customerId) proposalConditions.push(eq(proposals.customerId, range.customerId));

  const quotationConditions: SQL[] = [eq(quotations.tenantId, tenantId), isNull(quotations.deletedAt)];
  if (range.dateFrom) quotationConditions.push(gte(quotations.quotationDate, range.dateFrom));
  if (range.dateTo) quotationConditions.push(lte(quotations.quotationDate, range.dateTo));
  if (range.customerId) quotationConditions.push(eq(quotations.customerId, range.customerId));

  const orderConditions: SQL[] = [
    eq(saleOrders.tenantId, tenantId),
    isNull(saleOrders.deletedAt),
    sql`${saleOrders.status} not in ('DRAFT', 'CANCELLED')`,
  ];
  if (range.dateFrom) orderConditions.push(gte(saleOrders.orderDate, range.dateFrom));
  if (range.dateTo) orderConditions.push(lte(saleOrders.orderDate, range.dateTo));
  if (range.customerId) orderConditions.push(eq(saleOrders.customerId, range.customerId));

  const [proposalStage, quotationStage, negotiationStage, acceptedStage, orderStage] = await Promise.all([
    // A proposal carries no figure of its own, so its "value" is the quotation
    // it became — unconverted proposals contribute count but no value, which
    // is the honest reading rather than an invented estimate.
    db
      .select({
        documents: count(),
        value: sql<string>`coalesce(sum((
          select q.grand_total from quotations q where q.id = ${proposals.convertedToQuotationId}
        )), 0)`,
        /** How many of these proposals actually became a quotation — the only honest denominator-mate for a proposal conversion rate. */
        converted: sql<number>`count(${proposals.convertedToQuotationId})::int`,
      })
      .from(proposals)
      .where(and(...proposalConditions)),
    db
      .select({ documents: count(), value: sql<string>`coalesce(sum(${quotations.grandTotal}), 0)` })
      .from(quotations)
      .where(and(...quotationConditions)),
    db
      .select({ documents: count(), value: sql<string>`coalesce(sum(${quotationNegotiations.currentOffer}), 0)` })
      .from(quotationNegotiations)
      .innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId))
      .where(and(...quotationConditions, eq(quotationNegotiations.tenantId, tenantId))),
    // "Accepted" is the value actually settled on — the revision an accepted
    // negotiation produced, not the price first asked for.
    db
      .select({
        documents: count(),
        value: sql<string>`coalesce(sum((
          select r.grand_total from quotation_revisions r where r.id = ${quotationNegotiations.resultingRevisionId}
        )), 0)`,
      })
      .from(quotationNegotiations)
      .innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId))
      .where(and(...quotationConditions, eq(quotationNegotiations.tenantId, tenantId), eq(quotationNegotiations.status, 'ACCEPTED'))),
    db
      .select({ documents: count(), value: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)` })
      .from(saleOrders)
      .where(and(...orderConditions)),
  ]);

  const stage = (label: string, row: { documents: number; value: string } | undefined) => ({
    label,
    documents: row?.documents ?? 0,
    value: round2(num(row?.value)),
  });

  const stages = [
    stage('Proposals', proposalStage[0]),
    stage('Quotations', quotationStage[0]),
    stage('Negotiations', negotiationStage[0]),
    stage('Accepted', acceptedStage[0]),
    stage('Sale Orders', orderStage[0]),
  ];

  return {
    stages,
    /** Quotation → order is the conversion that matters commercially; the rest are visible as stage counts. */
    quotationToOrderPercent: pct(stages[4]!.documents, stages[1]!.documents),
    /**
     * Of the PROPOSALS raised, how many became a quotation.
     *
     * Deliberately not quotations ÷ proposals: most quotations are raised
     * directly and never had a proposal, so that ratio happily exceeds 100%
     * and means nothing. This counts only proposals that carry a converted
     * quotation id.
     */
    proposalToQuotationPercent: pct(num(proposalStage[0]?.converted), stages[0]!.documents),
  };
}

/* ------------------------------------------------------------------ */
/* §28 Negotiation dashboard                                           */
/* ------------------------------------------------------------------ */

function negotiationConditions(tenantId: string, range: CommercialRange): SQL[] {
  const conditions: SQL[] = [eq(quotationNegotiations.tenantId, tenantId)];
  if (range.dateFrom) conditions.push(gte(quotationNegotiations.negotiationDate, new Date(range.dateFrom)));
  if (range.dateTo) conditions.push(lte(quotationNegotiations.negotiationDate, new Date(`${range.dateTo}T23:59:59.999Z`)));
  if (range.customerId) conditions.push(eq(quotations.customerId, range.customerId));
  return conditions;
}

/**
 * Every negotiation in range, with the figure it settled on. Loaded once and
 * aggregated in memory rather than run as a dozen separate grouped queries —
 * the set is small (negotiations are deliberate, human-scale events) and one
 * pass keeps every KPI derived from exactly the same rows, so the headline
 * numbers and the charts can never disagree.
 */
async function loadNegotiations(tenantId: string, range: CommercialRange) {
  return db
    .select({
      id: quotationNegotiations.id,
      status: quotationNegotiations.status,
      currentOffer: quotationNegotiations.currentOffer,
      proposedPrice: quotationNegotiations.proposedPrice,
      negotiationDate: quotationNegotiations.negotiationDate,
      closedAt: quotationNegotiations.closedAt,
      requiredApprovalLevels: quotationNegotiations.requiredApprovalLevels,
      currentApprovalLevel: quotationNegotiations.currentApprovalLevel,
      customerName: customers.customerName,
      negotiatedBy: sql<string>`concat(${users.firstName}, ' ', ${users.lastName})`,
      /** Outer column written literally so the subquery cannot self-correlate — see lead.service.ts. */
      settledValue: sql<string | null>`(
        select r.grand_total from quotation_revisions r
        where r.id = "quotation_negotiations"."resulting_revision_id"
      )`,
    })
    .from(quotationNegotiations)
    .innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId))
    .innerJoin(customers, eq(customers.id, quotations.customerId))
    .innerJoin(users, eq(users.id, quotationNegotiations.negotiatedBy))
    .where(and(...negotiationConditions(tenantId, range), isNull(quotations.deletedAt)));
}

export async function getNegotiationDashboard(tenantId: string, range: CommercialRange) {
  const [rows, counterOffers, discountTrend] = await Promise.all([
    loadNegotiations(tenantId, range),
    db
      .select({ total: count() })
      .from(quotationNegotiationEvents)
      .innerJoin(quotationNegotiations, eq(quotationNegotiations.id, quotationNegotiationEvents.negotiationId))
      .innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId))
      .where(and(...negotiationConditions(tenantId, range), eq(quotationNegotiationEvents.eventType, 'CUSTOMER_COUNTER'))),
    // Opening and settled values are summed over the SAME negotiations — the
    // ones that actually settled. Summing every negotiation's opening value
    // against only the settled ones' outcomes counts open deals as if they had
    // been discounted to nothing, which inflated this line to 18.53% when the
    // real average was 5.94%.
    db
      .select({
        month: sql<string>`to_char(${quotationNegotiations.negotiationDate}, 'YYYY-MM')`,
        negotiations: count(),
        settledCount: sql<number>`count(${quotationNegotiations.resultingRevisionId})::int`,
        openingValue: sql<string>`coalesce(sum(case when ${quotationNegotiations.resultingRevisionId} is not null then ${quotationNegotiations.currentOffer} else 0 end), 0)`,
        settledValue: sql<string>`coalesce(sum((
          select r.grand_total from quotation_revisions r where r.id = ${quotationNegotiations.resultingRevisionId}
        )), 0)`,
      })
      .from(quotationNegotiations)
      .innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId))
      .where(and(...negotiationConditions(tenantId, range), isNull(quotations.deletedAt)))
      .groupBy(sql`to_char(${quotationNegotiations.negotiationDate}, 'YYYY-MM')`)
      .orderBy(sql`to_char(${quotationNegotiations.negotiationDate}, 'YYYY-MM')`),
  ]);

  /** An open negotiation's "final" figure is the latest offer on the table, never a guess at where it will land. */
  const finalValueOf = (r: (typeof rows)[number]) =>
    r.settledValue !== null ? num(r.settledValue) : num(r.proposedPrice ?? r.currentOffer);

  const settled = rows.filter((r) => r.status === 'ACCEPTED');
  const decided = rows.filter((r) => r.status === 'ACCEPTED' || r.status === 'REJECTED');

  // Averaged over settled negotiations only: a deal still running has no
  // duration yet, and including it would drag the average toward zero.
  const averageDays = settled.length
    ? Math.round(
        settled.reduce((acc, r) => acc + Math.max(0, (new Date(r.closedAt ?? Date.now()).getTime() - new Date(r.negotiationDate).getTime()) / 86_400_000), 0) /
          settled.length,
      )
    : 0;

  const averageDiscountPercent = settled.length
    ? round2(
        settled.reduce((acc, r) => {
          const opening = num(r.currentOffer);
          return acc + (opening > 0 ? ((opening - finalValueOf(r)) / opening) * 100 : 0);
        }, 0) / settled.length,
      )
    : 0;

  /**
   * Grouped the same way the headline and the trend are: only SETTLED deals
   * contribute value, because an open negotiation's latest offer is a position,
   * not a concession — counting it as one is the same error that inflated the
   * trend line to 18.53%. `negotiations` still counts every deal in the group
   * so the row shows the full workload, hence the separate `settledCount`.
   */
  const groupBy = (key: 'customerName' | 'negotiatedBy') => {
    const map = new Map<
      string,
      { name: string; negotiations: number; settledCount: number; openingValue: number; settledValue: number; concession: number }
    >();
    for (const r of rows) {
      const name = r[key];
      const bucket = map.get(name) ?? { name, negotiations: 0, settledCount: 0, openingValue: 0, settledValue: 0, concession: 0 };
      bucket.negotiations += 1;
      if (r.status === 'ACCEPTED') {
        const opening = num(r.currentOffer);
        const final = finalValueOf(r);
        bucket.settledCount += 1;
        bucket.openingValue += opening;
        bucket.settledValue += final;
        bucket.concession += opening - final;
      }
      map.set(name, bucket);
    }
    return [...map.values()]
      .map((b) => ({
        ...b,
        openingValue: round2(b.openingValue),
        settledValue: round2(b.settledValue),
        concession: round2(b.concession),
        discountPercent: pct(b.concession, b.openingValue),
      }))
      // Biggest settled book first; a group with nothing settled yet still
      // appears, ranked by how much it has in flight.
      .sort((a, b) => b.openingValue - a.openingValue || b.negotiations - a.negotiations)
      .slice(0, 10);
  };

  return {
    summary: {
      open: rows.filter((r) => ['OPEN', 'UNDER_DISCUSSION', 'CUSTOMER_COUNTER_OFFER'].includes(r.status)).length,
      customerCounterOffers: counterOffers[0]?.total ?? 0,
      pendingApproval: rows.filter((r) => r.status === 'INTERNAL_REVIEW').length,
      accepted: settled.length,
      rejected: rows.filter((r) => r.status === 'REJECTED').length,
      averageNegotiationDays: averageDays,
      averageDiscountPercent,
      /** What the accepted negotiations actually settled at — the money that will be invoiced. */
      negotiatedValue: round2(settled.reduce((acc, r) => acc + finalValueOf(r), 0)),
      /** What those same deals opened at, so the concession is visible rather than implied. */
      openingValue: round2(settled.reduce((acc, r) => acc + num(r.currentOffer), 0)),
      /** Of the negotiations that reached a decision — an open one is not yet a loss. */
      winRatePercent: pct(settled.length, decided.length),
      total: rows.length,
    },
    bySalesperson: groupBy('negotiatedBy'),
    byCustomer: groupBy('customerName'),
    discountTrend: discountTrend.map((t) => ({
      month: t.month,
      negotiations: t.negotiations,
      /** How many of that month's negotiations have settled — the rest carry no discount figure yet. */
      settledCount: t.settledCount,
      openingValue: round2(num(t.openingValue)),
      settledValue: round2(num(t.settledValue)),
      // Both sides come from the settled negotiations only, so this agrees
      // with the headline average instead of contradicting it.
      discountPercent: t.settledCount > 0 ? pct(num(t.openingValue) - num(t.settledValue), num(t.openingValue)) : 0,
    })),
    /** Biggest open exposures first — the deals worth chasing this week. */
    topOpen: rows
      .filter((r) => ['OPEN', 'UNDER_DISCUSSION', 'CUSTOMER_COUNTER_OFFER', 'INTERNAL_REVIEW'].includes(r.status))
      .map((r) => ({
        id: r.id,
        customerName: r.customerName,
        negotiatedBy: r.negotiatedBy,
        status: r.status,
        openingValue: round2(num(r.currentOffer)),
        latestOffer: round2(finalValueOf(r)),
        awaitingApproval: r.status === 'INTERNAL_REVIEW',
      }))
      .sort((a, b) => b.openingValue - a.openingValue)
      .slice(0, 10),
  };
}
