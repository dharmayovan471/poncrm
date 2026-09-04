export const ADJUSTMENT_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'REJECTED', 'CANCELLED'] as const;
export type AdjustmentStatus = (typeof ADJUSTMENT_STATUSES)[number];

/** Only a draft adjustment can still be edited. */
export const ADJUSTMENT_EDITABLE_STATUSES = ['DRAFT'] as const;

export const ADJUSTMENT_TYPES = ['INCREASE', 'DECREASE'] as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export const ADJUSTMENT_REASONS = [
  'PHYSICAL_COUNT',
  'DAMAGE',
  'EXPIRED',
  'LOST',
  'FOUND',
  'CORRECTION',
  'OTHER',
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export const TRANSFER_STATUSES = [
  'DRAFT',
  'APPROVED',
  'DISPATCHED',
  'PARTIALLY_RECEIVED',
  'COMPLETED',
  'CANCELLED',
] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

/** Stock can only leave the source once the transfer has been approved. */
export const TRANSFER_DISPATCHABLE_STATUSES = ['APPROVED'] as const;

/** Goods can only be received while something is actually in transit. */
export const TRANSFER_RECEIVABLE_STATUSES = ['DISPATCHED', 'PARTIALLY_RECEIVED'] as const;
