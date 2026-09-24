import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type { CreateProposalInput, CreateProposalVersionInput, DecideProposalInput, ProposalListQuery } from '@pon/shared';
import { PROPOSAL_TERMINAL_STATUSES } from '@pon/shared';
import { customerDivisions, customers, db, opportunities, productRequirements, proposalVersions, proposals, users } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { assertDivisionSelection } from './customer-division.service';
import { createSalesQuotation } from './sales-quotation.service';
import { resolvePrices } from './pricing.service';

const PROPOSAL_TEXT_FIELDS = [
  'divisionId',
  'contactId',
  'validUntil',
  'executiveSummary',
  'customerRequirement',
  'solutionDescription',
  'scopeOfWork',
  'deliverables',
  'implementationPlan',
  'commercialSummary',
  'termsConditions',
] as const;

type ProposalSnapshot = Record<(typeof PROPOSAL_TEXT_FIELDS)[number], string | null | undefined>;

function buildSnapshot(proposal: typeof proposals.$inferSelect): ProposalSnapshot {
  const snapshot = {} as ProposalSnapshot;
  for (const field of PROPOSAL_TEXT_FIELDS) {
    snapshot[field] = (proposal as unknown as Record<string, string | null>)[field] ?? null;
  }
  return snapshot;
}

function notDeleted() {
  return isNull(proposals.deletedAt);
}

export async function listProposals(tenantId: string, query: ProposalListQuery) {
  const conditions = [eq(proposals.tenantId, tenantId), notDeleted()];
  if (query.opportunityId) conditions.push(eq(proposals.opportunityId, query.opportunityId));
  if (query.status) conditions.push(eq(proposals.status, query.status));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: proposals.id,
        proposalNumber: proposals.proposalNumber,
        opportunityId: proposals.opportunityId,
        customerId: proposals.customerId,
        customerName: customers.customerName,
        proposalDate: proposals.proposalDate,
        validUntil: proposals.validUntil,
        status: proposals.status,
        currentVersion: proposals.currentVersion,
        preparedByName: sql<string>`concat(${users.firstName}, ' ', ${users.lastName})`,
      })
      .from(proposals)
      .innerJoin(customers, eq(customers.id, proposals.customerId))
      .innerJoin(users, eq(users.id, proposals.preparedBy))
      .where(where)
      .orderBy(desc(proposals.proposalDate))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(proposals).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getProposalById(tenantId: string, id: string) {
  const [proposal] = await db.select().from(proposals).where(and(eq(proposals.id, id), eq(proposals.tenantId, tenantId), notDeleted())).limit(1);
  if (!proposal) throw new NotFoundError('Proposal');

  const versions = await db
    .select()
    .from(proposalVersions)
    .where(and(eq(proposalVersions.tenantId, tenantId), eq(proposalVersions.proposalId, id)))
    .orderBy(desc(proposalVersions.versionNumber));

  return { ...proposal, versions };
}

export async function createProposal(tenantId: string, input: CreateProposalInput, createdBy: string) {
  const [opportunity] = await db
    .select({ id: opportunities.id, customerId: opportunities.customerId, divisionId: opportunities.divisionId, contactId: opportunities.contactId })
    .from(opportunities)
    .where(and(eq(opportunities.id, input.opportunityId), eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)))
    .limit(1);
  if (!opportunity) throw new NotFoundError('Opportunity');
  if (!opportunity.customerId) throw new ConflictError('This opportunity has no customer set — assign one before creating a proposal');
  const customerId = opportunity.customerId;

  const divisionId = input.divisionId ?? opportunity.divisionId ?? undefined;
  await assertDivisionSelection(tenantId, customerId, divisionId);

  return db.transaction(async (tx) => {
    const customer = await tx.query.customers.findFirst({ where: eq(customers.id, customerId), columns: { customerCode: true } });
    const division = divisionId
      ? await tx.query.customerDivisions.findFirst({ where: eq(customerDivisions.id, divisionId), columns: { divisionCode: true } })
      : null;
    const proposalNumber = await allocateDocumentNumber(tx, tenantId, 'PROPOSAL', { customerCode: customer?.customerCode, divisionCode: division?.divisionCode });

    const [proposal] = await tx
      .insert(proposals)
      .values({
        tenantId,
        proposalNumber,
        opportunityId: input.opportunityId,
        customerId,
        divisionId,
        contactId: input.contactId ?? opportunity.contactId ?? undefined,
        validUntil: input.validUntil ? new Date(input.validUntil) : undefined,
        preparedBy: createdBy,
        executiveSummary: input.executiveSummary,
        customerRequirement: input.customerRequirement,
        solutionDescription: input.solutionDescription,
        scopeOfWork: input.scopeOfWork,
        deliverables: input.deliverables,
        implementationPlan: input.implementationPlan,
        commercialSummary: input.commercialSummary,
        termsConditions: input.termsConditions,
        currentVersion: 1,
        createdBy,
      })
      .returning();
    if (!proposal) throw new Error('Failed to create proposal');

    await tx.insert(proposalVersions).values({
      tenantId,
      proposalId: proposal.id,
      versionNumber: 1,
      reason: 'Initial proposal',
      snapshot: buildSnapshot(proposal),
      status: 'ACTIVE',
      createdBy,
    });

    return proposal;
  });
}

/**
 * Cuts a new version. The version just superseded is never overwritten or
 * deleted (spec §12: "Never destroy previous versions") — this only ever
 * inserts, flipping the prior ACTIVE row to SUPERSEDED in the same
 * transaction as the live `proposals` row is updated to match.
 */
export async function createProposalVersion(tenantId: string, proposalId: string, input: CreateProposalVersionInput, createdBy: string) {
  const existing = await getProposalById(tenantId, proposalId);
  if ((PROPOSAL_TERMINAL_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A proposal in status ${existing.status} can no longer gain a new version`);
  }
  if (input.divisionId !== undefined) await assertDivisionSelection(tenantId, existing.customerId, input.divisionId);

  return db.transaction(async (tx) => {
    await tx.select({ id: proposals.id }).from(proposals).where(eq(proposals.id, proposalId)).for('update');

    await tx.update(proposalVersions).set({ status: 'SUPERSEDED' }).where(and(eq(proposalVersions.proposalId, proposalId), eq(proposalVersions.status, 'ACTIVE')));

    const [updated] = await tx
      .update(proposals)
      .set({
        divisionId: input.divisionId,
        contactId: input.contactId,
        validUntil: input.validUntil ? new Date(input.validUntil) : null,
        executiveSummary: input.executiveSummary,
        customerRequirement: input.customerRequirement,
        solutionDescription: input.solutionDescription,
        scopeOfWork: input.scopeOfWork,
        deliverables: input.deliverables,
        implementationPlan: input.implementationPlan,
        commercialSummary: input.commercialSummary,
        termsConditions: input.termsConditions,
        currentVersion: existing.currentVersion + 1,
        updatedBy: createdBy,
        updatedAt: new Date(),
      })
      .where(and(eq(proposals.id, proposalId), eq(proposals.tenantId, tenantId)))
      .returning();
    if (!updated) throw new Error('Failed to update proposal for new version');

    const [version] = await tx
      .insert(proposalVersions)
      .values({
        tenantId,
        proposalId,
        versionNumber: existing.currentVersion + 1,
        reason: input.reason,
        snapshot: buildSnapshot(updated),
        status: 'ACTIVE',
        createdBy,
      })
      .returning();
    if (!version) throw new Error('Failed to record proposal version');

    return version;
  });
}

export async function decideProposal(tenantId: string, proposalId: string, input: DecideProposalInput, updatedBy: string) {
  const existing = await getProposalById(tenantId, proposalId);
  if ((PROPOSAL_TERMINAL_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A proposal in status ${existing.status} can no longer change status`);
  }

  // Stamped on first arrival only — a proposal that goes back for review and
  // is resubmitted keeps the date it was first put to the customer, which is
  // what a cycle-time figure has to measure from.
  const [updated] = await db
    .update(proposals)
    .set({
      status: input.status,
      ...(input.status === 'SUBMITTED' && !existing.submittedAt ? { submittedAt: new Date() } : {}),
      ...(input.status === 'ACCEPTED' && !existing.acceptedAt ? { acceptedAt: new Date() } : {}),
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(proposals.id, proposalId), eq(proposals.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

/**
 * Turns a proposal into a priced quotation — the step that connects
 * Opportunity → Proposal → Quotation in the commercial flow.
 *
 * A proposal is narrative: it carries scope and commercial summary as prose,
 * never line items. The lines therefore come from the opportunity's own CRM
 * product requirements, with each rate resolved through the pricing engine
 * for this customer (customer special price → price list → standard), so the
 * quotation opens at the rate the customer is actually entitled to rather
 * than at a rate somebody retypes.
 *
 * Requirements without a product or quantity are skipped: a quotation line
 * needs both, and silently quoting a zero would be worse than saying so.
 */
export async function convertProposalToQuotation(tenantId: string, proposalId: string, quotationDate: string, userId: string) {
  const proposal = await getProposalById(tenantId, proposalId);
  if ((PROPOSAL_TERMINAL_STATUSES as readonly string[]).includes(proposal.status)) {
    throw new ConflictError(`A proposal in status ${proposal.status} can no longer be converted`);
  }

  const requirements = await db
    .select({
      productId: productRequirements.productId,
      quantity: productRequirements.quantity,
      estimatedUnitPrice: productRequirements.estimatedUnitPrice,
      uomId: productRequirements.uomId,
      description: productRequirements.description,
    })
    .from(productRequirements)
    .where(
      and(
        eq(productRequirements.tenantId, tenantId),
        eq(productRequirements.opportunityId, proposal.opportunityId),
        isNull(productRequirements.deletedAt),
      ),
    );

  const quotable = requirements.filter((r) => r.productId && Number(r.quantity) > 0);
  if (!quotable.length) {
    throw new ConflictError(
      'This opportunity has no CRM product with a quantity to quote — add products and quantities on the opportunity first',
    );
  }

  const resolved = await resolvePrices(
    tenantId,
    proposal.customerId,
    quotable.map((r) => ({ productId: r.productId!, quantity: Number(r.quantity) })),
  );

  const quotation = await createSalesQuotation(
    tenantId,
    {
      quotationDate,
      customerId: proposal.customerId,
      divisionId: proposal.divisionId ?? undefined,
      contactId: proposal.contactId ?? undefined,
      opportunityId: proposal.opportunityId,
      orderDiscountPercent: 0,
      shippingCharge: 0,
      otherCharges: 0,
      // The proposal's own commercial narrative rides along as the covering
      // note, so the quotation reads as a continuation rather than a restart.
      introNote: proposal.executiveSummary ?? undefined,
      remarks: proposal.commercialSummary ?? undefined,
      items: quotable.map((r, index) => ({
        productId: r.productId!,
        description: r.description ?? undefined,
        quantity: Number(r.quantity),
        uomId: r.uomId ?? undefined,
        // The engine's rate wins; the salesperson's pre-quotation estimate is
        // the fallback when no price is configured anywhere for this product.
        unitRate: resolved[index]!.source === 'NONE' ? Number(r.estimatedUnitPrice ?? 0) : resolved[index]!.unitPrice,
        discountPercent: 0,
        taxPercent: 0,
      })),
    },
    userId,
  );

  // Converting implies the customer agreed, so the acceptance date is stamped
  // here too when the proposal never passed through ACCEPTED explicitly —
  // otherwise the commercial reports show a converted proposal that was
  // apparently never accepted.
  await db
    .update(proposals)
    .set({
      status: 'CONVERTED',
      convertedToQuotationId: quotation.id,
      ...(proposal.acceptedAt ? {} : { acceptedAt: new Date() }),
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(and(eq(proposals.id, proposalId), eq(proposals.tenantId, tenantId)));

  return {
    proposal: await getProposalById(tenantId, proposalId),
    quotation,
    linesQuoted: quotable.length,
    linesSkipped: requirements.length - quotable.length,
    /**
     * Lines the pricing engine had no rate for and whose requirement carried
     * no estimate either — they land at zero. Reported rather than hidden: a
     * quotation of zeroes is easy to send by accident, and the caller should
     * be told to set the rates before it goes out.
     */
    linesWithoutPrice: resolved.filter((p, i) => p.source === 'NONE' && !Number(quotable[i]!.estimatedUnitPrice)).length,
  };
}

export async function deleteProposal(tenantId: string, id: string, deletedBy: string) {
  const existing = await getProposalById(tenantId, id);
  if (existing.status !== 'DRAFT') throw new ConflictError('Only a draft proposal can be deleted');

  await db.update(proposals).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(proposals.id, id), eq(proposals.tenantId, tenantId)));
  return existing;
}
