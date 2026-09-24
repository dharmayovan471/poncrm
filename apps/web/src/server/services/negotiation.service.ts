import { and, asc, count, desc, eq, isNull, or, sql } from 'drizzle-orm';
import type { AcceptNegotiationInput, CreateNegotiationInput, DecideNegotiationApprovalInput, NegotiationListQuery, RecordNegotiationEventInput } from '@pon/shared';
import {
  approvalWorkflowRules,
  db,
  quotationNegotiationApprovals,
  quotationNegotiationEvents,
  quotationNegotiations,
  quotationRevisions,
  quotations,
  users,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { getSalesQuotationById } from './sales-quotation.service';
import { solveOrderDiscountAmountForTarget, solveOrderDiscountPercentForTarget } from './sales-calc.service';
import { createQuotationRevision, getActiveRevision } from './quotation-revision.service';
import type { DbLike } from './number-series.service';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/**
 * How many approval levels a negotiated discount needs, from the tenant's own
 * `approval_workflow_rules` — module 'SALES', documentType
 * 'QUOTATION_NEGOTIATION'. Spec §7: "Approval rules should be configurable.
 * Do not hardcode approval percentages." This is the first real consumer of
 * that table; every other module (Sale Order, Purchase Order) still hardcodes
 * its own bands, a pre-existing gap this does not attempt to close elsewhere.
 *
 * `minAmount`/`maxAmount` are repurposed here as a discount PERCENT band
 * rather than a currency amount — the column names are generic on the table
 * (it serves any document type), and a percent band is what a discount
 * approval rule actually needs to express. No rules configured for a tenant
 * means no approval is required for any discount — the feature is opt-in,
 * matching how this table already behaves everywhere else in the codebase.
 */
async function resolveRequiredApprovalLevels(tenantId: string, discountPercent: number): Promise<number> {
  const rules = await db
    .select({ level: approvalWorkflowRules.level, minAmount: approvalWorkflowRules.minAmount, maxAmount: approvalWorkflowRules.maxAmount })
    .from(approvalWorkflowRules)
    .where(
      and(
        eq(approvalWorkflowRules.tenantId, tenantId),
        eq(approvalWorkflowRules.module, 'SALES'),
        eq(approvalWorkflowRules.documentType, 'QUOTATION_NEGOTIATION'),
        eq(approvalWorkflowRules.isActive, true),
        isNull(approvalWorkflowRules.deletedAt),
      ),
    );
  if (!rules.length) return 0;

  const matching = rules.filter((r) => {
    const min = r.minAmount === null ? -Infinity : num(r.minAmount);
    const max = r.maxAmount === null ? Infinity : num(r.maxAmount);
    return discountPercent >= min && discountPercent <= max;
  });
  if (!matching.length) return 0;
  return Math.max(...matching.map((r) => r.level));
}

function notDeletedQuotation() {
  return isNull(quotations.deletedAt);
}

export async function listNegotiations(tenantId: string, query: NegotiationListQuery) {
  const conditions = [eq(quotationNegotiations.tenantId, tenantId)];
  if (query.quotationId) conditions.push(eq(quotationNegotiations.quotationId, query.quotationId));
  if (query.status) conditions.push(eq(quotationNegotiations.status, query.status));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: quotationNegotiations.id,
        negotiationNumber: quotationNegotiations.negotiationNumber,
        quotationId: quotationNegotiations.quotationId,
        quotationNumber: quotations.quotationNumber,
        negotiationDate: quotationNegotiations.negotiationDate,
        currentOffer: quotationNegotiations.currentOffer,
        proposedPrice: quotationNegotiations.proposedPrice,
        customerExpectedPrice: quotationNegotiations.customerExpectedPrice,
        status: quotationNegotiations.status,
        requiredApprovalLevels: quotationNegotiations.requiredApprovalLevels,
        currentApprovalLevel: quotationNegotiations.currentApprovalLevel,
      })
      .from(quotationNegotiations)
      .innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId))
      .where(and(...conditions, notDeletedQuotation()))
      .orderBy(desc(quotationNegotiations.negotiationDate))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(quotationNegotiations).innerJoin(quotations, eq(quotations.id, quotationNegotiations.quotationId)).where(and(...conditions, notDeletedQuotation())),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getNegotiationById(tenantId: string, id: string) {
  const [row] = await db
    .select({
      negotiation: quotationNegotiations,
      negotiatedByName: sql<string>`concat(${users.firstName}, ' ', ${users.lastName})`,
    })
    .from(quotationNegotiations)
    .innerJoin(users, eq(users.id, quotationNegotiations.negotiatedBy))
    .where(and(eq(quotationNegotiations.id, id), eq(quotationNegotiations.tenantId, tenantId)))
    .limit(1);
  if (!row) throw new NotFoundError('Negotiation');

  const events = await db
    .select({
      id: quotationNegotiationEvents.id,
      eventType: quotationNegotiationEvents.eventType,
      amount: quotationNegotiationEvents.amount,
      notes: quotationNegotiationEvents.notes,
      createdAt: quotationNegotiationEvents.createdAt,
      createdByName: sql<string>`concat(${users.firstName}, ' ', ${users.lastName})`,
    })
    .from(quotationNegotiationEvents)
    .innerJoin(users, eq(users.id, quotationNegotiationEvents.createdBy))
    .where(eq(quotationNegotiationEvents.negotiationId, id))
    .orderBy(asc(quotationNegotiationEvents.createdAt));

  const approvals = await db
    .select({
      id: quotationNegotiationApprovals.id,
      approvalLevel: quotationNegotiationApprovals.approvalLevel,
      decision: quotationNegotiationApprovals.decision,
      comments: quotationNegotiationApprovals.comments,
      decidedAt: quotationNegotiationApprovals.decidedAt,
      approverName: sql<string>`concat(${users.firstName}, ' ', ${users.lastName})`,
    })
    .from(quotationNegotiationApprovals)
    .innerJoin(users, eq(users.id, quotationNegotiationApprovals.approverId))
    .where(eq(quotationNegotiationApprovals.negotiationId, id))
    .orderBy(asc(quotationNegotiationApprovals.approvalLevel));

  return { ...row.negotiation, negotiatedByName: row.negotiatedByName, events, approvals };
}

async function lockNegotiation(tx: DbLike, tenantId: string, id: string) {
  const [row] = await tx
    .select()
    .from(quotationNegotiations)
    .where(and(eq(quotationNegotiations.id, id), eq(quotationNegotiations.tenantId, tenantId)))
    .for('update');
  if (!row) throw new NotFoundError('Negotiation');
  return row;
}

export async function createNegotiation(tenantId: string, input: CreateNegotiationInput, userId: string) {
  const quotation = await getSalesQuotationById(tenantId, input.quotationId);
  if (quotation.status === 'CONVERTED') throw new ConflictError('This quotation has already been converted to a sale order');
  if (quotation.status === 'DRAFT') throw new ConflictError('Send the quotation before starting a negotiation on it');

  const activeRevision = await getActiveRevision(tenantId, input.quotationId);
  const requiredApprovalLevels = await resolveRequiredApprovalLevels(tenantId, input.discountPercent ?? 0);

  return db.transaction(async (tx) => {
    const negotiationNumber = await allocateDocumentNumber(tx, tenantId, 'NEGOTIATION', {});

    const [negotiation] = await tx
      .insert(quotationNegotiations)
      .values({
        tenantId,
        negotiationNumber,
        quotationId: input.quotationId,
        quotationRevisionId: activeRevision?.id,
        negotiatedBy: userId,
        customerContactId: input.customerContactId,
        negotiationType: input.negotiationType,
        customerRequest: input.customerRequest,
        currentOffer: input.currentOffer.toFixed(2),
        customerExpectedPrice: input.customerExpectedPrice?.toFixed(2),
        proposedPrice: input.proposedPrice?.toFixed(2),
        discountPercent: input.discountPercent?.toFixed(2),
        commercialTerms: input.commercialTerms,
        paymentTerms: input.paymentTerms,
        deliveryTerms: input.deliveryTerms,
        validUntil: input.validUntil ? new Date(input.validUntil) : undefined,
        remarks: input.remarks,
        nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : undefined,
        requiredApprovalLevels,
        createdBy: userId,
      })
      .returning();
    if (!negotiation) throw new Error('Failed to create negotiation');

    await tx.insert(quotationNegotiationEvents).values({
      tenantId,
      negotiationId: negotiation.id,
      eventType: 'CREATED',
      amount: input.currentOffer.toFixed(2),
      notes: input.customerRequest,
      createdBy: userId,
    });

    return negotiation;
  });
}

/** One step of the back-and-forth. Updates the negotiation's mutable fields per eventType and always leaves an auditable timeline row — spec §6. */
export async function recordNegotiationEvent(tenantId: string, negotiationId: string, input: RecordNegotiationEventInput, userId: string) {
  return db.transaction(async (tx) => {
    const negotiation = await lockNegotiation(tx, tenantId, negotiationId);
    if (['ACCEPTED', 'REJECTED', 'CLOSED'].includes(negotiation.status)) {
      throw new ConflictError(`This negotiation is ${negotiation.status.toLowerCase()} and can no longer be updated`);
    }

    const fieldUpdate: Partial<typeof negotiation> = {};
    switch (input.eventType) {
      case 'COUNTER_OFFER':
        if (input.amount === undefined) throw new ConflictError('A counter-offer needs an amount');
        fieldUpdate.proposedPrice = input.amount.toFixed(2);
        fieldUpdate.status = input.status ?? 'UNDER_DISCUSSION';
        break;
      case 'CUSTOMER_COUNTER':
        if (input.amount === undefined) throw new ConflictError("A customer counter needs the customer's amount");
        fieldUpdate.customerExpectedPrice = input.amount.toFixed(2);
        fieldUpdate.status = input.status ?? 'CUSTOMER_COUNTER_OFFER';
        break;
      case 'CUSTOMER_REQUEST':
        fieldUpdate.customerRequest = input.notes ?? negotiation.customerRequest;
        fieldUpdate.status = input.status ?? 'UNDER_DISCUSSION';
        break;
      case 'NOTE':
        if (input.status) fieldUpdate.status = input.status;
        break;
    }

    const [updated] = await tx
      .update(quotationNegotiations)
      .set({ ...fieldUpdate, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(quotationNegotiations.id, negotiationId), eq(quotationNegotiations.tenantId, tenantId)))
      .returning();

    await tx.insert(quotationNegotiationEvents).values({
      tenantId,
      negotiationId,
      eventType: input.eventType,
      amount: input.amount?.toFixed(2),
      notes: input.notes,
      createdBy: userId,
    });

    return updated!;
  });
}

/** Moves a negotiation into internal review — the gate before decide() can be called. A negotiation needing 0 levels skips straight to APPROVED. */
export async function requestNegotiationApproval(tenantId: string, negotiationId: string, userId: string) {
  return db.transaction(async (tx) => {
    const negotiation = await lockNegotiation(tx, tenantId, negotiationId);
    if (!['OPEN', 'UNDER_DISCUSSION', 'CUSTOMER_COUNTER_OFFER'].includes(negotiation.status)) {
      throw new ConflictError(`Cannot request approval from status ${negotiation.status}`);
    }

    const newStatus = negotiation.requiredApprovalLevels === 0 ? 'APPROVED' : 'INTERNAL_REVIEW';
    const [updated] = await tx
      .update(quotationNegotiations)
      .set({ status: newStatus, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(quotationNegotiations.id, negotiationId), eq(quotationNegotiations.tenantId, tenantId)))
      .returning();

    await tx.insert(quotationNegotiationEvents).values({
      tenantId,
      negotiationId,
      eventType: 'APPROVAL_REQUESTED',
      notes: negotiation.requiredApprovalLevels === 0 ? 'No approval band configured for this discount — auto-approved' : undefined,
      createdBy: userId,
    });

    return updated!;
  });
}

/** One approver's decision at the current level — mirrors sale-order.service.ts's decideSaleOrder exactly, including the row lock that prevents two approvers double-deciding the same level. */
export async function decideNegotiationApproval(tenantId: string, negotiationId: string, input: DecideNegotiationApprovalInput, approverId: string) {
  return db.transaction(async (tx) => {
    const negotiation = await lockNegotiation(tx, tenantId, negotiationId);
    if (negotiation.status !== 'INTERNAL_REVIEW') {
      throw new ConflictError(`Only a negotiation under internal review can be decided (current status: ${negotiation.status})`);
    }

    const level = negotiation.currentApprovalLevel + 1;
    await tx.insert(quotationNegotiationApprovals).values({ tenantId, negotiationId, approvalLevel: level, approverId, decision: input.decision, comments: input.comments });

    const rejected = input.decision === 'REJECTED';
    const fullyApproved = !rejected && level >= negotiation.requiredApprovalLevels;

    const [updated] = await tx
      .update(quotationNegotiations)
      .set({
        currentApprovalLevel: rejected ? negotiation.currentApprovalLevel : level,
        status: rejected ? 'REJECTED' : fullyApproved ? 'APPROVED' : 'INTERNAL_REVIEW',
        closedAt: rejected ? new Date() : undefined,
        updatedBy: approverId,
        updatedAt: new Date(),
      })
      .where(and(eq(quotationNegotiations.id, negotiationId), eq(quotationNegotiations.tenantId, tenantId)))
      .returning();

    await tx.insert(quotationNegotiationEvents).values({
      tenantId,
      negotiationId,
      eventType: rejected ? 'REJECTED' : 'APPROVAL_DECISION',
      notes: input.comments,
      createdBy: approverId,
    });

    return updated!;
  });
}

/**
 * Customer accepts. Requires the negotiation to be APPROVED (or, if no
 * approval band applies, still OPEN/UNDER_DISCUSSION/CUSTOMER_COUNTER_OFFER —
 * `requestNegotiationApproval` already fast-tracks a 0-level negotiation to
 * APPROVED, so in practice this only ever fires from APPROVED; the extra
 * statuses are accepted defensively rather than forcing a pointless
 * "request approval" click when nothing was ever going to require one).
 *
 * Produces the FINAL quotation revision per spec §8 — the accepted price is
 * expressed as the order-level discount that makes the quotation's grand
 * total equal it (see solveOrderDiscountPercentForTarget), leaving line
 * items untouched: a negotiation moves the commercial figure, not the scope.
 */
export async function acceptNegotiation(tenantId: string, negotiationId: string, input: AcceptNegotiationInput, userId: string) {
  const negotiation = await getNegotiationById(tenantId, negotiationId);
  if (!['APPROVED', 'OPEN', 'UNDER_DISCUSSION', 'CUSTOMER_COUNTER_OFFER'].includes(negotiation.status)) {
    throw new ConflictError(`This negotiation cannot be accepted from status ${negotiation.status}`);
  }
  if (negotiation.status !== 'APPROVED' && negotiation.requiredApprovalLevels > 0) {
    throw new ConflictError('This negotiation still needs approval before it can be accepted');
  }

  const quotation = await getSalesQuotationById(tenantId, negotiation.quotationId);
  const lines = quotation.items.map((i) => ({
    quantity: Number(i.quantity),
    unitRate: Number(i.unitRate),
    discountPercent: Number(i.discountPercent),
    taxPercent: Number(i.taxPercent),
  }));

  // Solved as an exact AMOUNT, not a percent: a negotiated price is agreed to
  // the rupee, and the percent column's 2dp cap would otherwise shift the
  // final revision a rupee away from what the customer signed off.
  const orderDiscountAmount = solveOrderDiscountAmountForTarget(
    lines,
    Number(quotation.shippingCharge),
    Number(quotation.otherCharges),
    0,
    input.finalPrice,
  );
  if (orderDiscountAmount === null) {
    throw new ConflictError('This price cannot be reached by discounting the current lines alone — cut a revision with different quantities/rates instead');
  }
  // The percent is stored alongside purely so the document can show one; the
  // amount above is what the totals engine actually applies.
  const { orderDiscountPercent } = solveOrderDiscountPercentForTarget(
    lines,
    Number(quotation.shippingCharge),
    Number(quotation.otherCharges),
    input.finalPrice,
  );

  const revision = await createQuotationRevision(
    tenantId,
    negotiation.quotationId,
    {
      reason: input.reason,
      quotationDate: quotation.quotationDate,
      validUntil: quotation.validUntil ?? undefined,
      divisionId: quotation.divisionId ?? undefined,
      contactId: quotation.contactId ?? undefined,
      paymentTermId: quotation.paymentTermId ?? undefined,
      orderDiscountPercent,
      orderDiscountAmount,
      shippingCharge: Number(quotation.shippingCharge),
      otherCharges: Number(quotation.otherCharges),
      remarks: input.remarks ?? quotation.remarks ?? undefined,
      items: quotation.items.map((i) => ({
        productId: i.productId,
        description: i.description ?? undefined,
        quantity: Number(i.quantity),
        uomId: i.uomId ?? undefined,
        unitRate: Number(i.unitRate),
        discountPercent: Number(i.discountPercent),
        taxGroupId: i.taxGroupId ?? undefined,
        taxPercent: Number(i.taxPercent),
      })),
    },
    userId,
    negotiationId,
  );

  await db.transaction(async (tx) => {
    await tx
      .update(quotationNegotiations)
      .set({ status: 'ACCEPTED', resultingRevisionId: revision.id, closedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(quotationNegotiations.id, negotiationId), eq(quotationNegotiations.tenantId, tenantId)));
    await tx.insert(quotationNegotiationEvents).values({
      tenantId,
      negotiationId,
      eventType: 'ACCEPTED',
      amount: input.finalPrice.toFixed(2),
      notes: input.remarks,
      createdBy: userId,
    });
  });

  return { negotiation: await getNegotiationById(tenantId, negotiationId), revision };
}

/** Withdraws/closes a negotiation that did not conclude in acceptance — the customer went cold, or the deal moved on. */
export async function closeNegotiation(tenantId: string, negotiationId: string, remarks: string | undefined, userId: string) {
  return db.transaction(async (tx) => {
    const negotiation = await lockNegotiation(tx, tenantId, negotiationId);
    if (['ACCEPTED', 'CLOSED'].includes(negotiation.status)) {
      throw new ConflictError(`This negotiation is already ${negotiation.status.toLowerCase()}`);
    }
    const [updated] = await tx
      .update(quotationNegotiations)
      .set({ status: 'CLOSED', closedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(quotationNegotiations.id, negotiationId), eq(quotationNegotiations.tenantId, tenantId)))
      .returning();
    await tx.insert(quotationNegotiationEvents).values({ tenantId, negotiationId, eventType: 'CLOSED', notes: remarks, createdBy: userId });
    return updated!;
  });
}
