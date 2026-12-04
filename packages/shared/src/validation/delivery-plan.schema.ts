import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** The whole delivery plan of one sale order, saved in one go (replaces the previous plan). */
export const saveDeliveryPlanSchema = z.object({
  rows: z
    .array(
      z.object({
        saleOrderItemId: z.string().uuid('Choose the item'),
        scheduleDate: isoDate,
        quantity: z.coerce.number().finite().positive('Quantity must be more than zero').max(999_999_999),
        deliveryAddress: z.string().trim().max(1000).optional().transform((v) => v || undefined),
        remarks: z.string().trim().max(500).optional().transform((v) => v || undefined),
      }),
    )
    .max(500),
});
export type SaveDeliveryPlanInput = z.infer<typeof saveDeliveryPlanSchema>;
export type SaveDeliveryPlanBody = z.input<typeof saveDeliveryPlanSchema>;

export const deliveryPlanBoardQuerySchema = z.object({
  /** Show lots due up to this date (overdue ones are always included). */
  to: isoDate.optional(),
  customerId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
});
export type DeliveryPlanBoardQuery = z.infer<typeof deliveryPlanBoardQuerySchema>;
