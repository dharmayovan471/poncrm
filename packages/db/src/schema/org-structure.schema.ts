import { sql } from 'drizzle-orm';
import { boolean, index, numeric, pgEnum, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';

/**
 * Not cosmetic — constrains which transaction types are valid against a
 * warehouse (e.g. Sales Issue cannot dispatch from RAW_MATERIAL). Enforced
 * server-side in warehouse.service.ts's assertWarehouseTypeAllowsTransaction.
 */
export const warehouseTypeEnum = pgEnum('warehouse_type', ['RAW_MATERIAL', 'WIP', 'FINISHED_GOODS', 'DISTRIBUTION']);

export const putawayStrategyEnum = pgEnum('putaway_strategy', [
  'FIXED_BIN',
  'NEAREST_EMPTY',
  'ZONE_BY_CATEGORY',
  'MANUAL',
]);

export const pickingStrategyEnum = pgEnum('picking_strategy', ['FIFO', 'FEFO', 'NEAREST_BIN', 'FIXED_BIN']);

/** Promoted from stub to a full master in the HRMS phase, mirroring how `warehouses` was promoted earlier. */
export const branches = pgTable(
  'branches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    addressLine1: varchar('address_line1', { length: 255 }),
    city: varchar('city', { length: 100 }),
    state: varchar('state', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('branches_tenant_id_idx').on(table.tenantId),
    uniqueIndex('branches_tenant_code_idx')
      .on(table.tenantId, table.code)
      .where(sql`deleted_at is null`),
  ],
);

/** Promoted from stub to a full master in the Purchase/Inventory phase. */
export const warehouses = pgTable(
  'warehouses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    branchId: uuid('branch_id').references(() => branches.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    /** FK deliberately omitted: `users` imports nothing from here, and adding the
        reverse reference would create a circular import between the two schema files. */
    managerId: uuid('manager_id'),
    addressLine1: varchar('address_line1', { length: 255 }),
    city: varchar('city', { length: 100 }),
    state: varchar('state', { length: 100 }),
    country: varchar('country', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),
    contactPerson: varchar('contact_person', { length: 150 }),
    contactNumber: varchar('contact_number', { length: 20 }),
    capacity: numeric('capacity', { precision: 14, scale: 2 }),
    /** A separate state-level tax registration, common where a warehouse sits in a different GST state than the tenant's primary registration. */
    gstNumber: varchar('gst_number', { length: 50 }),
    warehouseType: warehouseTypeEnum('warehouse_type').default('FINISHED_GOODS').notNull(),
    /** Off by default — small trading operations address stock at warehouse level only; putaway/picking/transfer only prompt for a bin once this is on. */
    binTrackingEnabled: boolean('bin_tracking_enabled').default(false).notNull(),
    defaultPutawayStrategy: putawayStrategyEnum('default_putaway_strategy').default('MANUAL').notNull(),
    defaultPickingStrategy: pickingStrategyEnum('default_picking_strategy').default('FIFO').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('warehouses_tenant_id_idx').on(table.tenantId),
    uniqueIndex('warehouses_tenant_code_idx').on(table.tenantId, table.code),
    index('warehouses_tenant_branch_idx').on(table.tenantId, table.branchId),
  ],
);

export const departments = pgTable(
  'departments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('departments_tenant_id_idx').on(table.tenantId)],
);

/** A physical site/facility distinct from a Branch (an org unit) — genuinely missing per investigation; e.g. a branch may operate out of several locations. */
export const locations = pgTable(
  'locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    addressLine1: varchar('address_line1', { length: 255 }),
    city: varchar('city', { length: 100 }),
    state: varchar('state', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('locations_tenant_id_idx').on(table.tenantId)],
);
