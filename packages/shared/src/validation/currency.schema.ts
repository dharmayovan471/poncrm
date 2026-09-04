import { z } from 'zod';

export const createCurrencySchema = z.object({
  code: z
    .string()
    .length(3, 'Use the 3-letter ISO code, e.g. INR')
    .regex(/^[A-Za-z]{3}$/, 'Use letters only')
    .transform((value) => value.toUpperCase()),
  name: z.string().min(1, 'Name is required').max(100),
  symbol: z.string().max(10).optional(),
  decimalPlaces: z.number().int().min(0).max(4, 'No currency has more than 4 minor units').default(2),
  isBaseCurrency: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type CreateCurrencyInput = z.infer<typeof createCurrencySchema>;

export const updateCurrencySchema = createCurrencySchema.partial();
export type UpdateCurrencyInput = z.infer<typeof updateCurrencySchema>;

export const currencyListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['code', 'name', 'createdAt']).default('code'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});
export type CurrencyListQuery = z.infer<typeof currencyListQuerySchema>;

export const createExchangeRateSchema = z
  .object({
    fromCurrencyId: z.string().uuid('Select the source currency'),
    toCurrencyId: z.string().uuid('Select the target currency'),
    rate: z.number().positive('Rate must be greater than 0'),
    effectiveDate: z.string().min(1, 'Effective date is required'),
    source: z.string().max(100).optional(),
  })
  .refine((v) => v.fromCurrencyId !== v.toCurrencyId, {
    message: 'A currency cannot be converted to itself',
    path: ['toCurrencyId'],
  });
export type CreateExchangeRateInput = z.infer<typeof createExchangeRateSchema>;

export const updateExchangeRateSchema = z.object({
  rate: z.number().positive('Rate must be greater than 0').optional(),
  source: z.string().max(100).optional(),
});
export type UpdateExchangeRateInput = z.infer<typeof updateExchangeRateSchema>;

export const exchangeRateListQuerySchema = z.object({
  fromCurrencyId: z.string().uuid().optional(),
  toCurrencyId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['effectiveDate', 'createdAt']).default('effectiveDate'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type ExchangeRateListQuery = z.infer<typeof exchangeRateListQuerySchema>;

/** "What rate applied to this pair on this date?" */
export const rateLookupQuerySchema = z.object({
  fromCurrencyId: z.string().uuid(),
  toCurrencyId: z.string().uuid(),
  onDate: z.string().min(1, 'A date is required'),
});
export type RateLookupQuery = z.infer<typeof rateLookupQuerySchema>;

export const createPaymentTermSchema = z.object({
  code: z.string().min(1, 'Code is required').max(30).transform((value) => value.toUpperCase()),
  name: z.string().min(1, 'Name is required').max(150),
  days: z.number().int().min(0, 'Credit days cannot be negative').max(3650).default(0),
  description: z.string().max(500).optional(),
  isActive: z.boolean().default(true),
});
export type CreatePaymentTermInput = z.infer<typeof createPaymentTermSchema>;

export const updatePaymentTermSchema = createPaymentTermSchema.partial();
export type UpdatePaymentTermInput = z.infer<typeof updatePaymentTermSchema>;

export const paymentTermListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['code', 'name', 'days', 'createdAt']).default('days'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});
export type PaymentTermListQuery = z.infer<typeof paymentTermListQuerySchema>;
