import { boolean, index, numeric, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes } from './crm-masters.schema';
import { tenants } from './tenants.schema';

/* ------------------------------------------------------------------ */
/* Simple lookup masters — code / name / description / active          */
/* ------------------------------------------------------------------ */

export const deliveryTypes = pgTable('delivery_types', masterColumns(), (t) => masterIndexes(t, 'delivery_types'));
export const shipmentTypes = pgTable('shipment_types', masterColumns(), (t) => masterIndexes(t, 'shipment_types'));
export const vehicleTypes = pgTable('vehicle_types', masterColumns(), (t) => masterIndexes(t, 'vehicle_types'));
export const deliveryStatuses = pgTable('delivery_statuses', masterColumns(), (t) => masterIndexes(t, 'delivery_statuses'));
export const shipmentStatuses = pgTable('shipment_statuses', masterColumns(), (t) => masterIndexes(t, 'shipment_statuses'));
export const dispatchReasons = pgTable('dispatch_reasons', masterColumns(), (t) => masterIndexes(t, 'dispatch_reasons'));
export const deliveryPriorities = pgTable('delivery_priorities', masterColumns(), (t) => masterIndexes(t, 'delivery_priorities'));
export const shippingAddressTypes = pgTable('shipping_address_types', masterColumns(), (t) => masterIndexes(t, 'shipping_address_types'));

/* ------------------------------------------------------------------ */
/* Real entities                                                        */
/* ------------------------------------------------------------------ */

export const drivers = pgTable(
  'drivers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    name: varchar('name', { length: 150 }).notNull(),
    licenseNumber: varchar('license_number', { length: 50 }),
    phone: varchar('phone', { length: 20 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('drivers_tenant_id_idx').on(table.tenantId)],
);

export const vehicles = pgTable(
  'vehicles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    vehicleNumber: varchar('vehicle_number', { length: 30 }).notNull(),
    vehicleTypeId: uuid('vehicle_type_id').references(() => vehicleTypes.id),
    capacity: numeric('capacity', { precision: 14, scale: 2 }),
    driverId: uuid('driver_id').references(() => drivers.id),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('vehicles_tenant_id_idx').on(table.tenantId),
    index('vehicles_tenant_number_idx').on(table.tenantId, table.vehicleNumber),
  ],
);

export const transporters = pgTable(
  'transporters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    contactPerson: varchar('contact_person', { length: 150 }),
    phone: varchar('phone', { length: 20 }),
    email: varchar('email', { length: 255 }),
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
    index('transporters_tenant_id_idx').on(table.tenantId),
    index('transporters_tenant_code_idx').on(table.tenantId, table.code),
  ],
);
