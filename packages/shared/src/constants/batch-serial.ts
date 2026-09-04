export const SERIAL_STATUSES = ['AVAILABLE', 'RESERVED', 'ISSUED', 'RETURNED', 'DAMAGED', 'SCRAPPED'] as const;
export type SerialStatus = (typeof SERIAL_STATUSES)[number];

/** Statuses where the unit is still physically held and counts toward stock. */
export const SERIAL_IN_STOCK_STATUSES = ['AVAILABLE', 'RESERVED', 'RETURNED'] as const;

/** Windows the expiry report offers. */
export const EXPIRY_WINDOWS = [7, 30, 60, 90] as const;
export type ExpiryWindow = (typeof EXPIRY_WINDOWS)[number];
