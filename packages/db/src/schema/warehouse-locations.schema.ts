import { sql } from 'drizzle-orm';
import { boolean, index, integer, numeric, pgEnum, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { warehouses } from './org-structure.schema';
import { tenants } from './tenants.schema';

/**
 * A bin can be open for use, temporarily blocked (stock-take, damage, spill)
 * or retired. Blocking is separate from deactivating because a blocked bin
 * still holds its contents — it just cannot be picked from or put away to.
 */
export const binStatusEnum = pgEnum('bin_status', ['AVAILABLE', 'BLOCKED', 'RESERVED', 'INACTIVE']);

/** What a bin is meant to hold — drives putaway suggestions. */
export const binTypeEnum = pgEnum('bin_type', ['STORAGE', 'PICKING', 'BULK', 'RECEIVING', 'DISPATCH', 'QUARANTINE', 'RETURNS']);

/** What a zone is used for on the floor — mirrors binType's role for the level above it. */
export const zoneTypeEnum = pgEnum('zone_type', ['RECEIVING', 'STORAGE', 'PICKING', 'DISPATCH', 'QUARANTINE', 'DAMAGED']);

/**
 * Warehouse → Zone → Rack → Bin.
 *
 * Each level is uniquely coded within its parent rather than within the
 * tenant: two warehouses both having a zone "A" is normal, and forcing
 * globally unique codes would make people invent prefixes the labels on the
 * racks do not carry.
 */
export const zones = pgTable(
  'zones',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    zoneType: zoneTypeEnum('zone_type').default('STORAGE').notNull(),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('zones_tenant_id_idx').on(table.tenantId),
    index('zones_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
    // Partial: a soft-deleted zone releases its code for reuse.
    uniqueIndex('zones_warehouse_code_idx')
      .on(table.tenantId, table.warehouseId, table.code)
      .where(sql`${table.deletedAt} is null`),
  ],
);

export const racks = pgTable(
  'racks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    zoneId: uuid('zone_id')
      .notNull()
      .references(() => zones.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    /** Physical shape, for putaway planning and floor maps. */
    rows: integer('rows'),
    columns: integer('columns'),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('racks_tenant_id_idx').on(table.tenantId),
    index('racks_tenant_zone_idx').on(table.tenantId, table.zoneId),
    uniqueIndex('racks_zone_code_idx')
      .on(table.tenantId, table.zoneId, table.code)
      .where(sql`${table.deletedAt} is null`),
  ],
);

/**
 * Optional level between Rack and Bin. Most warehouses address stock
 * straight from rack to bin (`bins.shelfId` stays null); shelves exist for
 * tenants that need finer granularity without forcing it on everyone else.
 */
export const shelves = pgTable(
  'shelves',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    rackId: uuid('rack_id')
      .notNull()
      .references(() => racks.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('shelves_tenant_id_idx').on(table.tenantId),
    index('shelves_tenant_rack_idx').on(table.tenantId, table.rackId),
    uniqueIndex('shelves_rack_code_idx')
      .on(table.tenantId, table.rackId, table.code)
      .where(sql`${table.deletedAt} is null`),
  ],
);

export const bins = pgTable(
  'bins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    rackId: uuid('rack_id')
      .notNull()
      .references(() => racks.id),
    /** Set only when the rack's storage is broken down into shelves. */
    shelfId: uuid('shelf_id').references(() => shelves.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }),

    /**
     * The full address, e.g. `MAIN/A/R01/B-04`, denormalised on write.
     * Bins are read constantly (labels, pick lists, scanners) and joined up
     * three levels each time otherwise.
     */
    locationCode: varchar('location_code', { length: 150 }).notNull(),

    binType: binTypeEnum('bin_type').default('STORAGE').notNull(),
    status: binStatusEnum('status').default('AVAILABLE').notNull(),
    capacity: numeric('capacity', { precision: 14, scale: 4 }),
    capacityUom: varchar('capacity_uom', { length: 20 }),
    /** Row/column position within the rack, for a floor map. */
    rowPosition: integer('row_position'),
    columnPosition: integer('column_position'),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('bins_tenant_id_idx').on(table.tenantId),
    index('bins_tenant_rack_idx').on(table.tenantId, table.rackId),
    index('bins_tenant_status_idx').on(table.tenantId, table.status),
    uniqueIndex('bins_rack_code_idx')
      .on(table.tenantId, table.rackId, table.code)
      .where(sql`${table.deletedAt} is null`),
    /** The scannable address has to resolve to exactly one live bin per tenant. */
    uniqueIndex('bins_tenant_location_code_idx')
      .on(table.tenantId, table.locationCode)
      .where(sql`${table.deletedAt} is null`),
  ],
);
