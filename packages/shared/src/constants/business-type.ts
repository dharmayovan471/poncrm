export const BUSINESS_TYPES = ['TRADING', 'MANUFACTURING', 'BOTH'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];
