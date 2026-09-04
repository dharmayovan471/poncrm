import { boolean, index, pgTable, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

/**
 * Country/State are objective geographic facts, not tenant-configurable
 * business classification — unlike every other master in this schema, these
 * are deliberately global (no `tenantId`) and seeded once for the whole
 * platform, the same list for every tenant.
 */
export const countries = pgTable(
  'countries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 2 }).notNull(), // ISO 3166-1 alpha-2
    name: varchar('name', { length: 100 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
  },
  (table) => [uniqueIndex('countries_code_idx').on(table.code)],
);

export const states = pgTable(
  'states',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    countryId: uuid('country_id')
      .notNull()
      .references(() => countries.id),
    code: varchar('code', { length: 10 }),
    name: varchar('name', { length: 100 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
  },
  (table) => [index('states_country_idx').on(table.countryId)],
);

/**
 * Districts start unseeded — unlike Country/State there is no canonical
 * global dataset to preload, so tenants populate the ones they operate in.
 * Still global (no tenantId), matching Country/State's own precedent.
 */
export const districts = pgTable(
  'districts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    stateId: uuid('state_id')
      .notNull()
      .references(() => states.id),
    name: varchar('name', { length: 150 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
  },
  (table) => [
    index('districts_state_idx').on(table.stateId),
    uniqueIndex('districts_state_name_idx').on(table.stateId, table.name),
  ],
);
