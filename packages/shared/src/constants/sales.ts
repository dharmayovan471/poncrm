export const SALES_QUOTATION_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED'] as const;
export type SalesQuotationStatus = (typeof SALES_QUOTATION_STATUSES)[number];

/** Only a draft quotation can still have its lines/terms changed. */
export const SALES_QUOTATION_EDITABLE_STATUSES = ['DRAFT'] as const;

export const SALE_ORDER_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'CONFIRMED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED'] as const;
export type SaleOrderStatus = (typeof SALE_ORDER_STATUSES)[number];

/** Only a draft order can still have its lines/terms freely changed — a confirmed order needs a real amendment flow this phase does not build. */
export const SALE_ORDER_EDITABLE_STATUSES = ['DRAFT'] as const;

/** A confirmed (stock-reserved) order can be dispatched from; nothing earlier has anything to pick yet. */
export const SALE_ORDER_DISPATCHABLE_STATUSES = ['CONFIRMED', 'PARTIALLY_FULFILLED'] as const;
