export const SALES_QUOTATION_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED'] as const;
export type SalesQuotationStatus = (typeof SALES_QUOTATION_STATUSES)[number];

/** Only a draft quotation can still have its lines/terms changed. */
export const SALES_QUOTATION_EDITABLE_STATUSES = ['DRAFT'] as const;

export const SALE_ORDER_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'CONFIRMED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED'] as const;
export type SaleOrderStatus = (typeof SALE_ORDER_STATUSES)[number];

/** Only a draft order can still have its lines/terms freely changed — a confirmed order needs a real amendment flow this phase does not build. */
export const SALE_ORDER_EDITABLE_STATUSES = ['DRAFT'] as const;

/** A confirmed (stock-reserved) order can be delivered from; nothing earlier has anything to pick yet. */
export const SALE_ORDER_DISPATCHABLE_STATUSES = ['CONFIRMED', 'PARTIALLY_FULFILLED'] as const;

export const DELIVERY_STATUSES = ['DRAFT', 'POSTED', 'CANCELLED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const SALES_INVOICE_STATUSES = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const;
export type SalesInvoiceStatus = (typeof SALES_INVOICE_STATUSES)[number];

/** An invoice becomes payable the moment it's issued; a fully-paid or cancelled one is not. */
export const SALES_INVOICE_PAYABLE_STATUSES = ['ISSUED', 'PARTIALLY_PAID'] as const;

// ---------------------------------------------------------------------------
// Quotation revisions
// ---------------------------------------------------------------------------

/** Only one revision per quotation is ACTIVE at a time — the rest are superseded, never deleted. */
export const QUOTATION_REVISION_STATUSES = ['ACTIVE', 'SUPERSEDED'] as const;
export type QuotationRevisionStatus = (typeof QUOTATION_REVISION_STATUSES)[number];

// ---------------------------------------------------------------------------
// Negotiation
// ---------------------------------------------------------------------------

export const NEGOTIATION_STATUSES = [
  'OPEN',
  'UNDER_DISCUSSION',
  'CUSTOMER_COUNTER_OFFER',
  'INTERNAL_REVIEW',
  'APPROVED',
  'ACCEPTED',
  'REJECTED',
  'CLOSED',
] as const;
export type NegotiationStatus = (typeof NEGOTIATION_STATUSES)[number];

/** A negotiation still open for events/decisions — the rest are terminal. */
export const NEGOTIATION_OPEN_STATUSES = ['OPEN', 'UNDER_DISCUSSION', 'CUSTOMER_COUNTER_OFFER', 'INTERNAL_REVIEW', 'APPROVED'] as const;

export const NEGOTIATION_EVENT_TYPES = [
  'CREATED',
  'CUSTOMER_REQUEST',
  'COUNTER_OFFER',
  'CUSTOMER_COUNTER',
  'APPROVAL_REQUESTED',
  'APPROVAL_DECISION',
  'ACCEPTED',
  'REJECTED',
  'CLOSED',
  'NOTE',
] as const;
export type NegotiationEventType = (typeof NEGOTIATION_EVENT_TYPES)[number];

// ---------------------------------------------------------------------------
// Proposal
// ---------------------------------------------------------------------------

export const PROPOSAL_STATUSES = [
  'DRAFT',
  'PREPARED',
  'INTERNAL_REVIEW',
  'SUBMITTED',
  'CUSTOMER_REVIEW',
  'NEGOTIATION',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'CONVERTED',
] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** A terminal proposal cannot gain a new version or change status further. */
export const PROPOSAL_TERMINAL_STATUSES = ['REJECTED', 'EXPIRED', 'CONVERTED'] as const;

/** Only one version per proposal is ACTIVE at a time, mirroring quotation revisions. */
export const PROPOSAL_VERSION_STATUSES = ['ACTIVE', 'SUPERSEDED'] as const;
export type ProposalVersionStatus = (typeof PROPOSAL_VERSION_STATUSES)[number];
