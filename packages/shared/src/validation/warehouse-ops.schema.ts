import { z } from 'zod';

export const WAREHOUSE_TASK_STATUSES = ['PENDING', 'PARTIAL', 'COMPLETED'] as const;
export type WarehouseTaskStatus = (typeof WAREHOUSE_TASK_STATUSES)[number];

const warehouseTaskListQueryBase = z.object({
  warehouseId: z.string().uuid().optional(),
  status: z.enum(WAREHOUSE_TASK_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['createdAt', 'status']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});

export const putawayTaskListQuerySchema = warehouseTaskListQueryBase;
export type PutawayTaskListQuery = z.infer<typeof putawayTaskListQuerySchema>;

export const pickTaskListQuerySchema = warehouseTaskListQueryBase;
export type PickTaskListQuery = z.infer<typeof pickTaskListQuerySchema>;

export const confirmPutawaySchema = z.object({
  actualBinId: z.string().uuid('Select a bin'),
  /** Required only when actualBinId differs from the system-suggested bin — enforced in the service, not the schema, since the suggestion isn't known here. */
  overrideReason: z.string().max(500).optional(),
});
export type ConfirmPutawayInput = z.infer<typeof confirmPutawaySchema>;

export const confirmPickSchema = z.object({
  actualBinId: z.string().uuid('Select a bin').optional(),
  pickedQuantity: z.number().min(0, 'Picked quantity cannot be negative'),
  batchNumber: z.string().max(50).optional(),
});
export type ConfirmPickInput = z.infer<typeof confirmPickSchema>;

export const WAREHOUSE_ACCESS_MODES = ['ALL', 'SPECIFIC'] as const;
export type WarehouseAccessMode = (typeof WAREHOUSE_ACCESS_MODES)[number];

export const assignWarehouseScopeSchema = z
  .object({
    warehouseAccessMode: z.enum(WAREHOUSE_ACCESS_MODES),
    warehouseIds: z.array(z.string().uuid()).default([]),
  })
  .refine((v) => v.warehouseAccessMode === 'ALL' || v.warehouseIds.length > 0, {
    message: 'Select at least one warehouse, or switch to All Warehouses',
    path: ['warehouseIds'],
  });
export type AssignWarehouseScopeInput = z.infer<typeof assignWarehouseScopeSchema>;
