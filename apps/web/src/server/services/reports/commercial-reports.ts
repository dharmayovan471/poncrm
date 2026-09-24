import { and, asc, desc, eq, gte, ilike, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { PERMISSIONS } from '@pon/shared';
import {
  customers,
  db,
  opportunities,
  proposals,
  quotationNegotiations,
  quotationRevisions,
  quotations,
  saleOrders,
  users,
} from '../../db';
import type { ReportSpec } from './report-registry';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const paged = <T>(rows: T[], query: { page: number; pageSize: number }) =>
  rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);

function sumColumns(rows: Record<string, unknown>[], keys: string[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const key of keys) {
    totals[key] = Math.round(rows.reduce((sum, row) => sum + num(row[key]), 0) * 10000) / 10000;
  }
  return totals;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0);
const daysBetween = (from: Date | string | null, to: Date | string | null) => {
  if (!from || !to) return 0;
  return Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000));
};

/* ------------------------------------------------------------------ */
/* 1. Quotation Revision Report                                        */
/* ------------------------------------------------------------------ */

/**
 * Every revision with the value it moved from and to. "Previous value" is the
 * preceding revision's total rather than the quotation's current one — the
 * point of the report is what each revision changed, and the live figure has
 * long since moved on.
 */
const quotationRevisionReport: ReportSpec = {
  id: 'quotation-revision',
  name: 'Quotation Revision Report',
  group: 'COMMERCIAL',
  description: 'Every quotation revision, what it changed the value from and to, and why.',
  permission: PERMISSIONS.SQ_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'search'],
  columns: [
    { key: 'quotationNumber', label: 'Quotation' },
    { key: 'customerName', label: 'Customer' },
    { key: 'revision', label: 'Revision' },
    { key: 'revisionDate', label: 'Revision Date', type: 'date' },
    { key: 'previousValue', label: 'Previous Value', type: 'money' },
    { key: 'newValue', label: 'New Value', type: 'money' },
    { key: 'difference', label: 'Difference', type: 'money', total: true },
    { key: 'changedBy', label: 'Changed By' },
    { key: 'reason', label: 'Reason' },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(quotationRevisions.tenantId, tenantId), isNull(quotations.deletedAt)];
    if (q.dateFrom) c.push(gte(quotationRevisions.createdAt, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(quotationRevisions.createdAt, new Date(`${q.dateTo}T23:59:59.999Z`)));
    if (q.customerId) c.push(eq(quotations.customerId, q.customerId));
    if (q.search) c.push(ilike(quotations.quotationNumber, `%${q.search}%`));

    const raw = await db
      .select({
        quotationId: quotationRevisions.quotationId,
        quotationNumber: quotations.quotationNumber,
        customerName: customers.customerName,
        revisionNumber: quotationRevisions.revisionNumber,
        revisionDate: quotationRevisions.createdAt,
        newValue: quotationRevisions.grandTotal,
        reason: quotationRevisions.reason,
        status: quotationRevisions.status,
        changedBy: sql<string>`concat(${users.firstName}, ' ', ${users.lastName})`,
      })
      .from(quotationRevisions)
      .innerJoin(quotations, eq(quotations.id, quotationRevisions.quotationId))
      .innerJoin(customers, eq(customers.id, quotations.customerId))
      .innerJoin(users, eq(users.id, quotationRevisions.createdBy))
      .where(and(...c))
      .orderBy(desc(quotationRevisions.createdAt), asc(quotationRevisions.revisionNumber));

    // The previous value is the revision numerically before this one on the
    // same quotation, which needs the full set per quotation — not just the
    // filtered page.
    const previousByKey = new Map<string, number>();
    const allRevisions = await db
      .select({ quotationId: quotationRevisions.quotationId, revisionNumber: quotationRevisions.revisionNumber, grandTotal: quotationRevisions.grandTotal })
      .from(quotationRevisions)
      .where(eq(quotationRevisions.tenantId, tenantId));
    for (const r of allRevisions) previousByKey.set(`${r.quotationId}:${r.revisionNumber}`, num(r.grandTotal));

    const rows = raw.map((r) => {
      const previousValue = previousByKey.get(`${r.quotationId}:${r.revisionNumber - 1}`) ?? null;
      const newValue = num(r.newValue);
      return {
        quotationNumber: r.quotationNumber,
        customerName: r.customerName,
        revision: `Rev ${String(r.revisionNumber).padStart(2, '0')}`,
        revisionDate: r.revisionDate,
        previousValue,
        newValue,
        // Rev 00 has nothing before it, so it shows no movement rather than a
        // meaningless "increase" equal to its own value.
        difference: previousValue === null ? 0 : Math.round((newValue - previousValue) * 100) / 100,
        changedBy: r.changedBy,
        reason: r.reason,
        status: r.status,
      };
    });

    return { rows: paged(rows, q), totals: sumColumns(rows, ['difference']), total: rows.length };
  },
};

/* ------------------------------------------------------------------ */
/* 2. Negotiation Report                                               */
/* ------------------------------------------------------------------ */

const negotiationReport: ReportSpec = {
  id: 'negotiation-summary',
  name: 'Negotiation Report',
  group: 'COMMERCIAL',
  description: 'Every negotiation with its opening and closing value, how long it ran, and how it ended.',
  permission: PERMISSIONS.NEGOTIATION_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'search'],
  columns: [
    { key: 'negotiationNumber', label: 'Negotiation' },
    { key: 'customerName', label: 'Customer' },
    { key: 'quotationNumber', label: 'Quotation' },
    { key: 'initialValue', label: 'Initial Value', type: 'money', total: true },
    { key: 'finalValue', label: 'Final Value', type: 'money', total: true },
    { key: 'concession', label: 'Concession', type: 'money', total: true },
    { key: 'discountPercent', label: 'Discount %', type: 'number' },
    { key: 'roundCount', label: 'Rounds', type: 'number' },
    { key: 'durationDays', label: 'Duration (days)', type: 'number' },
    { key: 'status', label: 'Final Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(quotationNegotiations.tenantId, tenantId), isNull(quotations.deletedAt)];
    if (q.dateFrom) c.push(gte(quotationNegotiations.negotiationDate, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(quotationNegotiations.negotiationDate, new Date(`${q.dateTo}T23:59:59.999Z`)));
    if (q.customerId) c.push(eq(quotations.customerId, q.customerId));
    if (q.search) c.push(ilike(quotationNegotiations.negotiationNumber, `%${q.search}%`));

    const raw = await db
      .select({
        id: quotationNegotiations.id,
        negotiationNumber: quotationNegotiations.negotiationNumber,
        customerName: customers.customerName,
        quotationNumber: quotations.quotationNumber,
        initialValue: quotationNegotiations.currentOffer,
        proposedPrice: quotationNegotiations.proposedPrice,
        customerExpectedPrice: quotationNegotiations.customerExpectedPrice,
        status: quotationNegotiations.status,
        negotiationDate: quotationNegotiations.negotiationDate,
        closedAt: quotationNegotiations.closedAt,
        resultingRevisionId: quotationNegotiations.resultingRevisionId,
        // Counted in SQL rather than by loading every event row.
        roundCount: sql<number>`(
          select count(*)::int from quotation_negotiation_events e
          where e.negotiation_id = ${quotationNegotiations.id}
            and e.event_type in ('COUNTER_OFFER', 'CUSTOMER_COUNTER')
        )`,
        /** The value the accepted revision actually landed on — the only figure that is a settled fact. */
        settledValue: sql<string | null>`(
          select r.grand_total from quotation_revisions r where r.id = ${quotationNegotiations.resultingRevisionId}
        )`,
      })
      .from(quotationNegotiations)
      .innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId))
      .innerJoin(customers, eq(customers.id, quotations.customerId))
      .where(and(...c))
      .orderBy(desc(quotationNegotiations.negotiationDate));

    const rows = raw.map((r) => {
      const initialValue = num(r.initialValue);
      // An accepted negotiation reports the revision it produced; one still
      // running reports the latest offer on the table, never a guess.
      const finalValue = r.settledValue !== null ? num(r.settledValue) : num(r.proposedPrice ?? r.customerExpectedPrice ?? r.initialValue);
      return {
        negotiationNumber: r.negotiationNumber,
        customerName: r.customerName,
        quotationNumber: r.quotationNumber,
        initialValue,
        finalValue,
        concession: Math.round((initialValue - finalValue) * 100) / 100,
        discountPercent: pct(initialValue - finalValue, initialValue),
        roundCount: r.roundCount,
        durationDays: daysBetween(r.negotiationDate, r.closedAt ?? new Date()),
        status: r.status,
      };
    });

    return { rows: paged(rows, q), totals: sumColumns(rows, ['initialValue', 'finalValue', 'concession']), total: rows.length };
  },
};

/* ------------------------------------------------------------------ */
/* 3. Proposal Report                                                  */
/* ------------------------------------------------------------------ */

const proposalReport: ReportSpec = {
  id: 'proposal-register',
  name: 'Proposal Report',
  group: 'COMMERCIAL',
  description: 'Every proposal with its opportunity, version, status and the value it converted to.',
  permission: PERMISSIONS.PROPOSAL_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'search'],
  columns: [
    { key: 'proposalNumber', label: 'Proposal' },
    { key: 'opportunityNumber', label: 'Opportunity' },
    { key: 'customerName', label: 'Customer' },
    { key: 'proposalDate', label: 'Proposal Date', type: 'date' },
    { key: 'version', label: 'Version', type: 'number' },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'submittedAt', label: 'Submitted', type: 'date' },
    { key: 'acceptedAt', label: 'Accepted', type: 'date' },
    { key: 'quotedValue', label: 'Quoted Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(proposals.tenantId, tenantId), isNull(proposals.deletedAt)];
    if (q.dateFrom) c.push(gte(proposals.proposalDate, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(proposals.proposalDate, new Date(`${q.dateTo}T23:59:59.999Z`)));
    if (q.customerId) c.push(eq(proposals.customerId, q.customerId));
    if (q.search) c.push(ilike(proposals.proposalNumber, `%${q.search}%`));

    const rows = await db
      .select({
        proposalNumber: proposals.proposalNumber,
        opportunityNumber: opportunities.opportunityNumber,
        customerName: customers.customerName,
        proposalDate: proposals.proposalDate,
        version: proposals.currentVersion,
        status: proposals.status,
        submittedAt: proposals.submittedAt,
        acceptedAt: proposals.acceptedAt,
        /**
         * A proposal carries no figure of its own — it is narrative. The only
         * honest value is the quotation it became, so an unconverted proposal
         * reports 0 rather than an invented estimate.
         */
        quotedValue: sql<string>`coalesce((
          select qt.grand_total from quotations qt where qt.id = ${proposals.convertedToQuotationId}
        ), 0)`,
      })
      .from(proposals)
      .innerJoin(customers, eq(customers.id, proposals.customerId))
      .innerJoin(opportunities, eq(opportunities.id, proposals.opportunityId))
      .where(and(...c))
      .orderBy(desc(proposals.proposalDate));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['quotedValue']), total: rows.length };
  },
};

/* ------------------------------------------------------------------ */
/* 4. Proposal → Quotation conversion                                  */
/* ------------------------------------------------------------------ */

const proposalConversionReport: ReportSpec = {
  id: 'proposal-conversion',
  name: 'Proposal → Quotation Conversion',
  group: 'COMMERCIAL',
  description: 'How proposals progressed, by customer, and what share became quotations.',
  permission: PERMISSIONS.PROPOSAL_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId'],
  columns: [
    { key: 'customerName', label: 'Customer' },
    { key: 'proposals', label: 'Proposals', type: 'number', total: true },
    { key: 'submitted', label: 'Submitted', type: 'number', total: true },
    { key: 'accepted', label: 'Accepted', type: 'number', total: true },
    { key: 'rejected', label: 'Rejected', type: 'number', total: true },
    { key: 'converted', label: 'Converted', type: 'number', total: true },
    { key: 'conversionPercent', label: 'Conversion %', type: 'number' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(proposals.tenantId, tenantId), isNull(proposals.deletedAt)];
    if (q.dateFrom) c.push(gte(proposals.proposalDate, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(proposals.proposalDate, new Date(`${q.dateTo}T23:59:59.999Z`)));
    if (q.customerId) c.push(eq(proposals.customerId, q.customerId));

    const raw = await db
      .select({
        customerName: customers.customerName,
        status: proposals.status,
        submittedAt: proposals.submittedAt,
        convertedToQuotationId: proposals.convertedToQuotationId,
      })
      .from(proposals)
      .innerJoin(customers, eq(customers.id, proposals.customerId))
      .where(and(...c));

    const byCustomer = new Map<string, { proposals: number; submitted: number; accepted: number; rejected: number; converted: number }>();
    for (const r of raw) {
      const bucket = byCustomer.get(r.customerName) ?? { proposals: 0, submitted: 0, accepted: 0, rejected: 0, converted: 0 };
      bucket.proposals += 1;
      // "Submitted" counts anything that reached the customer, including the
      // ones that have since moved on — a stage count that only looked at the
      // current status would undercount every proposal that progressed.
      if (r.submittedAt) bucket.submitted += 1;
      if (r.status === 'ACCEPTED' || r.status === 'CONVERTED') bucket.accepted += 1;
      if (r.status === 'REJECTED') bucket.rejected += 1;
      if (r.convertedToQuotationId) bucket.converted += 1;
      byCustomer.set(r.customerName, bucket);
    }

    const rows = [...byCustomer.entries()]
      .map(([customerName, b]) => ({ customerName, ...b, conversionPercent: pct(b.converted, b.proposals) }))
      .sort((a, b) => b.proposals - a.proposals);

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['proposals', 'submitted', 'accepted', 'rejected', 'converted']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 5. Quotation → Sale Order conversion                                */
/* ------------------------------------------------------------------ */

const quotationConversionReport: ReportSpec = {
  id: 'quotation-conversion',
  name: 'Quotation → Sale Order Conversion',
  group: 'COMMERCIAL',
  description: 'Quotation volume and value against what converted to orders, and what was lost.',
  permission: PERMISSIONS.SQ_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId'],
  columns: [
    { key: 'customerName', label: 'Customer' },
    { key: 'quotationCount', label: 'Quotations', type: 'number', total: true },
    { key: 'quotationValue', label: 'Quoted Value', type: 'money', total: true },
    { key: 'convertedCount', label: 'Converted', type: 'number', total: true },
    { key: 'convertedValue', label: 'Converted Value', type: 'money', total: true },
    { key: 'conversionPercent', label: 'Conversion %', type: 'number' },
    { key: 'lostValue', label: 'Lost Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(quotations.tenantId, tenantId), isNull(quotations.deletedAt)];
    if (q.dateFrom) c.push(gte(quotations.quotationDate, q.dateFrom));
    if (q.dateTo) c.push(lte(quotations.quotationDate, q.dateTo));
    if (q.customerId) c.push(eq(quotations.customerId, q.customerId));

    const raw = await db
      .select({
        customerName: customers.customerName,
        grandTotal: quotations.grandTotal,
        status: quotations.status,
        convertedToSaleOrderId: quotations.convertedToSaleOrderId,
      })
      .from(quotations)
      .innerJoin(customers, eq(customers.id, quotations.customerId))
      .where(and(...c));

    const byCustomer = new Map<string, { quotationCount: number; quotationValue: number; convertedCount: number; convertedValue: number; lostValue: number }>();
    for (const r of raw) {
      const bucket = byCustomer.get(r.customerName) ?? { quotationCount: 0, quotationValue: 0, convertedCount: 0, convertedValue: 0, lostValue: 0 };
      const value = num(r.grandTotal);
      bucket.quotationCount += 1;
      bucket.quotationValue += value;
      if (r.convertedToSaleOrderId || r.status === 'CONVERTED') {
        bucket.convertedCount += 1;
        bucket.convertedValue += value;
      }
      // Lost is only what was explicitly turned down or expired — a quotation
      // still open is not a loss, and counting it as one would overstate the
      // figure every month.
      if (r.status === 'REJECTED' || r.status === 'EXPIRED') bucket.lostValue += value;
      byCustomer.set(r.customerName, bucket);
    }

    const rows = [...byCustomer.entries()]
      .map(([customerName, b]) => ({
        customerName,
        quotationCount: b.quotationCount,
        quotationValue: Math.round(b.quotationValue * 100) / 100,
        convertedCount: b.convertedCount,
        convertedValue: Math.round(b.convertedValue * 100) / 100,
        conversionPercent: pct(b.convertedCount, b.quotationCount),
        lostValue: Math.round(b.lostValue * 100) / 100,
      }))
      .sort((a, b) => b.quotationValue - a.quotationValue);

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['quotationCount', 'quotationValue', 'convertedCount', 'convertedValue', 'lostValue']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 6. Negotiation Discount Report                                      */
/* ------------------------------------------------------------------ */

/**
 * Built for the management question the spec names directly — who is
 * discounting, and by how much. Grouped per negotiation rather than
 * summarised per person, so an outlier deal stays visible instead of being
 * averaged away.
 */
const negotiationDiscountReport: ReportSpec = {
  id: 'negotiation-discount',
  name: 'Negotiation Discount Report',
  group: 'COMMERCIAL',
  description: 'Discount given per negotiation against the band that was approved — for spotting excessive discounting.',
  permission: PERMISSIONS.NEGOTIATION_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'search'],
  columns: [
    { key: 'negotiatedBy', label: 'Salesperson' },
    { key: 'negotiationNumber', label: 'Negotiation' },
    { key: 'quotationNumber', label: 'Quotation' },
    { key: 'customerName', label: 'Customer' },
    { key: 'originalPrice', label: 'Original Price', type: 'money', total: true },
    { key: 'negotiatedPrice', label: 'Negotiated Price', type: 'money', total: true },
    { key: 'discountPercent', label: 'Discount %', type: 'number' },
    { key: 'approvalLevels', label: 'Approvals Required', type: 'number' },
    { key: 'approvalsGiven', label: 'Approvals Given', type: 'number' },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(quotationNegotiations.tenantId, tenantId), isNull(quotations.deletedAt)];
    if (q.dateFrom) c.push(gte(quotationNegotiations.negotiationDate, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(quotationNegotiations.negotiationDate, new Date(`${q.dateTo}T23:59:59.999Z`)));
    if (q.customerId) c.push(eq(quotations.customerId, q.customerId));
    if (q.search) c.push(ilike(quotationNegotiations.negotiationNumber, `%${q.search}%`));

    const raw = await db
      .select({
        negotiatedBy: sql<string>`concat(${users.firstName}, ' ', ${users.lastName})`,
        negotiationNumber: quotationNegotiations.negotiationNumber,
        quotationNumber: quotations.quotationNumber,
        customerName: customers.customerName,
        originalPrice: quotationNegotiations.currentOffer,
        proposedPrice: quotationNegotiations.proposedPrice,
        status: quotationNegotiations.status,
        approvalLevels: quotationNegotiations.requiredApprovalLevels,
        approvalsGiven: quotationNegotiations.currentApprovalLevel,
        settledValue: sql<string | null>`(
          select r.grand_total from quotation_revisions r where r.id = ${quotationNegotiations.resultingRevisionId}
        )`,
      })
      .from(quotationNegotiations)
      .innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId))
      .innerJoin(customers, eq(customers.id, quotations.customerId))
      .innerJoin(users, eq(users.id, quotationNegotiations.negotiatedBy))
      .where(and(...c))
      .orderBy(desc(quotationNegotiations.negotiationDate));

    const rows = raw
      .map((r) => {
        const originalPrice = num(r.originalPrice);
        const negotiatedPrice = r.settledValue !== null ? num(r.settledValue) : num(r.proposedPrice ?? r.originalPrice);
        return {
          negotiatedBy: r.negotiatedBy,
          negotiationNumber: r.negotiationNumber,
          quotationNumber: r.quotationNumber,
          customerName: r.customerName,
          originalPrice,
          negotiatedPrice,
          discountPercent: pct(originalPrice - negotiatedPrice, originalPrice),
          approvalLevels: r.approvalLevels,
          approvalsGiven: r.approvalsGiven,
          status: r.status,
        };
      })
      // Steepest discount first: the rows worth management's attention are the
      // reason this report exists.
      .sort((a, b) => b.discountPercent - a.discountPercent);

    return { rows: paged(rows, q), totals: sumColumns(rows, ['originalPrice', 'negotiatedPrice']), total: rows.length };
  },
};

export const COMMERCIAL_REPORT_SPECS: ReportSpec[] = [
  quotationRevisionReport,
  negotiationReport,
  proposalReport,
  proposalConversionReport,
  quotationConversionReport,
  negotiationDiscountReport,
];
