import { z } from 'zod';
import { NEGOTIATION_EVENT_TYPES, NEGOTIATION_STATUSES, PROPOSAL_STATUSES } from '../constants/sales';
import { salesQuotationItemSchema } from './quotation.schema';

// ---------------------------------------------------------------------------
// Quotation revisions
// ---------------------------------------------------------------------------

/**
 * A revision resubmits the full header+line state, same shape as updating a
 * quotation — the difference is purely server-side (a snapshot is cut instead
 * of the row being overwritten). Reusing salesQuotationItemSchema for lines
 * keeps the two paths from drifting apart.
 */
export const createQuotationRevisionSchema = z.object({
  reason: z.string().min(1, 'Say what changed in this revision').max(255),
  quotationDate: z.string().min(1),
  validUntil: z.string().optional(),
  divisionId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  paymentTermId: z.string().uuid().optional(),
  orderDiscountPercent: z.number().min(0).max(100).default(0),
  /**
   * An exact order-discount amount that overrides the percent. Set by
   * negotiation acceptance so a price agreed to the rupee is not shifted by
   * the percent column's 2dp rounding; left unset on a hand-cut revision.
   */
  orderDiscountAmount: z.number().min(0).optional(),
  shippingCharge: z.number().min(0).default(0),
  otherCharges: z.number().min(0).default(0),
  remarks: z.string().max(2000).optional(),
  items: z.array(salesQuotationItemSchema).min(1, 'Add at least one line item'),
});
export type CreateQuotationRevisionInput = z.infer<typeof createQuotationRevisionSchema>;

export const compareQuotationRevisionsQuerySchema = z.object({
  from: z.coerce.number().int().min(0),
  to: z.coerce.number().int().min(0),
});
export type CompareQuotationRevisionsQuery = z.infer<typeof compareQuotationRevisionsQuerySchema>;

// ---------------------------------------------------------------------------
// Negotiation
// ---------------------------------------------------------------------------

export const createNegotiationSchema = z.object({
  quotationId: z.string().uuid('Select a quotation'),
  customerContactId: z.string().uuid().optional(),
  negotiationType: z.string().max(100).optional(),
  customerRequest: z.string().max(4000).optional(),
  currentOffer: z.number().min(0, 'Current offer cannot be negative'),
  customerExpectedPrice: z.number().min(0).optional(),
  proposedPrice: z.number().min(0).optional(),
  discountPercent: z.number().min(0).max(100).optional(),
  commercialTerms: z.string().max(4000).optional(),
  paymentTerms: z.string().max(2000).optional(),
  deliveryTerms: z.string().max(2000).optional(),
  validUntil: z.string().optional(),
  remarks: z.string().max(4000).optional(),
  nextFollowUpAt: z.string().optional(),
});
export type CreateNegotiationInput = z.infer<typeof createNegotiationSchema>;

/**
 * Records one step of the back-and-forth — a counter-offer, a customer
 * counter, a plain note. `eventType` picks which of the negotiation's own
 * fields this event updates (see negotiation.service.ts's recordEvent); not
 * every event carries an amount (a NOTE need not).
 */
export const recordNegotiationEventSchema = z.object({
  eventType: z.enum(NEGOTIATION_EVENT_TYPES).exclude(['CREATED', 'APPROVAL_REQUESTED', 'APPROVAL_DECISION', 'ACCEPTED', 'CLOSED']),
  amount: z.number().min(0).optional(),
  notes: z.string().max(4000).optional(),
  status: z.enum(NEGOTIATION_STATUSES).optional(),
});
export type RecordNegotiationEventInput = z.infer<typeof recordNegotiationEventSchema>;

export const decideNegotiationApprovalSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  comments: z.string().max(2000).optional(),
});
export type DecideNegotiationApprovalInput = z.infer<typeof decideNegotiationApprovalSchema>;

export const acceptNegotiationSchema = z.object({
  finalPrice: z.number().min(0, 'Final price cannot be negative'),
  reason: z.string().max(255).default('Final negotiated terms'),
  remarks: z.string().max(2000).optional(),
});
export type AcceptNegotiationInput = z.infer<typeof acceptNegotiationSchema>;

export const negotiationListQuerySchema = z.object({
  quotationId: z.string().uuid().optional(),
  status: z.enum(NEGOTIATION_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(25),
});
export type NegotiationListQuery = z.infer<typeof negotiationListQuerySchema>;

// ---------------------------------------------------------------------------
// Proposal
// ---------------------------------------------------------------------------

const proposalFields = {
  divisionId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  validUntil: z.string().optional(),
  executiveSummary: z.string().max(4000).optional(),
  customerRequirement: z.string().max(4000).optional(),
  solutionDescription: z.string().max(8000).optional(),
  scopeOfWork: z.string().max(8000).optional(),
  deliverables: z.string().max(4000).optional(),
  implementationPlan: z.string().max(8000).optional(),
  commercialSummary: z.string().max(4000).optional(),
  termsConditions: z.string().max(8000).optional(),
};

export const createProposalSchema = z.object({
  opportunityId: z.string().uuid('Select an opportunity'),
  ...proposalFields,
});
export type CreateProposalInput = z.infer<typeof createProposalSchema>;

/** Cuts a new version — same fields as create, plus the reason for the change. Never overwrites the version it replaces (proposal.service.ts snapshots first). */
export const createProposalVersionSchema = z.object({
  reason: z.string().min(1, 'Say what changed in this version').max(255),
  ...proposalFields,
});
export type CreateProposalVersionInput = z.infer<typeof createProposalVersionSchema>;

export const decideProposalSchema = z.object({
  status: z.enum(PROPOSAL_STATUSES),
  remarks: z.string().max(2000).optional(),
});
export type DecideProposalInput = z.infer<typeof decideProposalSchema>;

export const proposalListQuerySchema = z.object({
  opportunityId: z.string().uuid().optional(),
  status: z.enum(PROPOSAL_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(25),
});
export type ProposalListQuery = z.infer<typeof proposalListQuerySchema>;
