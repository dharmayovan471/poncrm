import { z } from 'zod';

export const COUNT_STATUSES = ['DRAFT', 'IN_PROGRESS', 'PENDING_APPROVAL', 'APPROVED', 'COMPLETED', 'CANCELLED'] as const;
export type CountStatus = (typeof COUNT_STATUSES)[number];

export const createStockCountSchema = z.object({
  countDate: z.string().min(1, 'Count date is required'),
  warehouseId: z.string().uuid('Select a warehouse'),
  /** Narrows the count's scope within the warehouse — leave unset to count the whole warehouse. */
  zoneId: z.string().uuid().optional(),
  binId: z.string().uuid().optional(),
  /** Default on: the counter-facing read withholds systemQuantity until a line is submitted, to avoid biasing the count. */
  blindCount: z.boolean().default(true),
  remarks: z.string().max(2000).optional(),
  /**
   * Products to count. Leave empty to sheet every product that currently holds
   * stock in the warehouse — the usual choice for a full count.
   */
  productIds: z.array(z.string().uuid()).optional(),
});
export type CreateStockCountInput = z.infer<typeof createStockCountSchema>;

export const recordCountSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        countedQuantity: z.number().min(0, 'Counted quantity cannot be negative'),
        remarks: z.string().max(500).optional(),
      }),
    )
    .min(1, 'Enter a count on at least one line'),
});
export type RecordCountInput = z.infer<typeof recordCountSchema>;

export const decideStockCountSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  comments: z.string().max(2000).optional(),
});
export type DecideStockCountInput = z.infer<typeof decideStockCountSchema>;

export const stockCountListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(COUNT_STATUSES).optional(),
  warehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['countNumber', 'countDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type StockCountListQuery = z.infer<typeof stockCountListQuerySchema>;
