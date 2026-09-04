import { z } from 'zod';

export const BIN_STATUSES = ['AVAILABLE', 'BLOCKED', 'RESERVED', 'INACTIVE'] as const;
export type BinStatus = (typeof BIN_STATUSES)[number];

export const BIN_TYPES = ['STORAGE', 'PICKING', 'BULK', 'RECEIVING', 'DISPATCH', 'QUARANTINE', 'RETURNS'] as const;
export type BinType = (typeof BIN_TYPES)[number];

export const ZONE_TYPES = ['RECEIVING', 'STORAGE', 'PICKING', 'DISPATCH', 'QUARANTINE', 'DAMAGED'] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];

/** Codes end up on printed labels and in scanners, so keep them terse and uniform. */
const locationCode = z
  .string()
  .min(1, 'Code is required')
  .max(30, 'Code cannot exceed 30 characters')
  .regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/, 'Use letters, numbers and hyphens only')
  .transform((value) => value.toUpperCase());

export const createZoneSchema = z.object({
  warehouseId: z.string().uuid('Select a warehouse'),
  code: locationCode,
  name: z.string().min(1, 'Name is required').max(150),
  description: z.string().max(500).optional(),
  zoneType: z.enum(ZONE_TYPES).default('STORAGE'),
  isActive: z.boolean().default(true),
});
export type CreateZoneInput = z.infer<typeof createZoneSchema>;

/** The parent cannot move — a zone belongs to the warehouse it is built in. */
export const updateZoneSchema = createZoneSchema.omit({ warehouseId: true }).partial();
export type UpdateZoneInput = z.infer<typeof updateZoneSchema>;

export const createRackSchema = z.object({
  zoneId: z.string().uuid('Select a zone'),
  code: locationCode,
  name: z.string().min(1, 'Name is required').max(150),
  rows: z.number().int().positive('Rows must be greater than 0').max(999).optional(),
  columns: z.number().int().positive('Columns must be greater than 0').max(999).optional(),
  isActive: z.boolean().default(true),
});
export type CreateRackInput = z.infer<typeof createRackSchema>;

export const updateRackSchema = createRackSchema.omit({ zoneId: true }).partial();
export type UpdateRackInput = z.infer<typeof updateRackSchema>;

/** Optional level between Rack and Bin — most warehouses skip it and address stock straight from rack to bin. */
export const createShelfSchema = z.object({
  rackId: z.string().uuid('Select a rack'),
  code: locationCode,
  name: z.string().min(1, 'Name is required').max(150),
  isActive: z.boolean().default(true),
});
export type CreateShelfInput = z.infer<typeof createShelfSchema>;

export const updateShelfSchema = createShelfSchema.omit({ rackId: true }).partial();
export type UpdateShelfInput = z.infer<typeof updateShelfSchema>;

export const shelfListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  rackId: z.string().uuid().optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['code', 'name', 'createdAt']).default('code'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});
export type ShelfListQuery = z.infer<typeof shelfListQuerySchema>;

export const createBinSchema = z.object({
  rackId: z.string().uuid('Select a rack'),
  /** Only set when the rack's storage is broken down into shelves. */
  shelfId: z.string().uuid().optional(),
  code: locationCode,
  name: z.string().max(150).optional(),
  binType: z.enum(BIN_TYPES).default('STORAGE'),
  status: z.enum(BIN_STATUSES).default('AVAILABLE'),
  capacity: z.number().min(0, 'Capacity cannot be negative').optional(),
  capacityUom: z.string().max(20).optional(),
  rowPosition: z.number().int().positive().max(999).optional(),
  columnPosition: z.number().int().positive().max(999).optional(),
  isActive: z.boolean().default(true),
});
export type CreateBinInput = z.infer<typeof createBinSchema>;

export const updateBinSchema = createBinSchema.omit({ rackId: true }).partial();
export type UpdateBinInput = z.infer<typeof updateBinSchema>;

/**
 * Generates a grid of bins across a rack in one go. Numbering a 6×20 rack by
 * hand is 120 forms, which is how location data ends up half-entered.
 */
export const generateBinsSchema = z
  .object({
    rackId: z.string().uuid('Select a rack'),
    /** All generated bins land under this shelf when set — leave unset to attach them directly to the rack. */
    shelfId: z.string().uuid().optional(),
    rows: z.number().int().positive('Rows must be greater than 0').max(100),
    columns: z.number().int().positive('Columns must be greater than 0').max(100),
    /** Prefix for the generated code, e.g. `B` gives B-01-01. */
    prefix: z
      .string()
      .max(10)
      .regex(/^[A-Za-z0-9-]*$/, 'Use letters, numbers and hyphens only')
      .default('B'),
    binType: z.enum(BIN_TYPES).default('STORAGE'),
    capacity: z.number().min(0).optional(),
    capacityUom: z.string().max(20).optional(),
  })
  .refine((v) => v.rows * v.columns <= 2000, {
    message: 'That would create more than 2000 bins — split the rack instead',
    path: ['rows'],
  });
export type GenerateBinsInput = z.infer<typeof generateBinsSchema>;

export const zoneListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  warehouseId: z.string().uuid().optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['code', 'name', 'createdAt']).default('code'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});
export type ZoneListQuery = z.infer<typeof zoneListQuerySchema>;

export const rackListQuerySchema = zoneListQuerySchema.extend({
  zoneId: z.string().uuid().optional(),
});
export type RackListQuery = z.infer<typeof rackListQuerySchema>;

export const binListQuerySchema = rackListQuerySchema.extend({
  rackId: z.string().uuid().optional(),
  shelfId: z.string().uuid().optional(),
  status: z.enum(BIN_STATUSES).optional(),
  binType: z.enum(BIN_TYPES).optional(),
});
export type BinListQuery = z.infer<typeof binListQuerySchema>;
