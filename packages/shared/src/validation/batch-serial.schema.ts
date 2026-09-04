import { z } from 'zod';
import { SERIAL_STATUSES } from '../constants/batch-serial';

export const batchListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  productId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  /** Only batches with stock left. */
  availableOnly: z.coerce.boolean().optional(),
  /** Expiring within N days; 0 means already expired. */
  expiringInDays: z.coerce.number().int().min(0).max(3650).optional(),
  expiredOnly: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['batchNumber', 'expiryDate', 'availableQuantity', 'createdAt']).default('expiryDate'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});
export type BatchListQuery = z.infer<typeof batchListQuerySchema>;

export const serialListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  productId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
  status: z.enum(SERIAL_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['serialNumber', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type SerialListQuery = z.infer<typeof serialListQuerySchema>;

/** Manual status change on a unit, e.g. writing off a damaged item. */
export const updateSerialStatusSchema = z.object({
  status: z.enum(SERIAL_STATUSES),
  remarks: z.string().max(500).optional(),
});
export type UpdateSerialStatusInput = z.infer<typeof updateSerialStatusSchema>;
