import { z } from 'zod';

/** Not cosmetic — constrains which transaction types are valid against the warehouse. See warehouse.service.ts's assertWarehouseTypeAllowsTransaction. */
export const WAREHOUSE_TYPES = ['RAW_MATERIAL', 'WIP', 'FINISHED_GOODS', 'DISTRIBUTION'] as const;
export type WarehouseType = (typeof WAREHOUSE_TYPES)[number];

/** Manufacturing-only types — hidden from a TRADING tenant's warehouse-type picker. */
export const MANUFACTURING_ONLY_WAREHOUSE_TYPES: readonly WarehouseType[] = ['RAW_MATERIAL', 'WIP'];

export const PUTAWAY_STRATEGIES = ['FIXED_BIN', 'NEAREST_EMPTY', 'ZONE_BY_CATEGORY', 'MANUAL'] as const;
export type PutawayStrategy = (typeof PUTAWAY_STRATEGIES)[number];

export const PICKING_STRATEGIES = ['FIFO', 'FEFO', 'NEAREST_BIN', 'FIXED_BIN'] as const;
export type PickingStrategy = (typeof PICKING_STRATEGIES)[number];

export const createWarehouseSchema = z.object({
  code: z.string().min(1, 'Warehouse code is required').max(30),
  name: z.string().min(1, 'Warehouse name is required').max(150),
  branchId: z.string().uuid().optional(),
  managerId: z.string().uuid().optional(),
  addressLine1: z.string().max(255).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  postalCode: z.string().max(20).optional(),
  contactPerson: z.string().max(150).optional(),
  contactNumber: z.string().max(20).optional(),
  capacity: z.number().min(0, 'Capacity cannot be negative').optional(),
  gstNumber: z.string().max(50).optional(),
  warehouseType: z.enum(WAREHOUSE_TYPES).default('FINISHED_GOODS'),
  binTrackingEnabled: z.boolean().default(false),
  defaultPutawayStrategy: z.enum(PUTAWAY_STRATEGIES).default('MANUAL'),
  defaultPickingStrategy: z.enum(PICKING_STRATEGIES).default('FIFO'),
  isActive: z.boolean().default(true),
});
export type CreateWarehouseInput = z.infer<typeof createWarehouseSchema>;

export const updateWarehouseSchema = createWarehouseSchema.partial();
export type UpdateWarehouseInput = z.infer<typeof updateWarehouseSchema>;

export const warehouseListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  branchId: z.string().uuid().optional(),
  warehouseType: z.enum(WAREHOUSE_TYPES).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['name', 'code', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type WarehouseListQuery = z.infer<typeof warehouseListQuerySchema>;
