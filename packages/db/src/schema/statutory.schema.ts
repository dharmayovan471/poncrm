import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * Statutory rates (spec §31, §35).
 *
 * Nothing in this file has a default that means anything legally. Rates,
 * ceilings and slabs are all data a tenant enters, effective-dated, because
 * they differ by state and change by legislation — and a rate compiled into the
 * engine is a rate nobody can correct without a release.
 *
 * The consequence is deliberate: a fresh tenant computes no PF, no ESI and no
 * PT until somebody enters the numbers. The payroll run's validation says so
 * plainly rather than quietly paying everybody too much.
 */

export const statutoryTypeEnum = pgEnum('hr_statutory_type', ['PF', 'ESI', 'PT', 'TDS', 'LWF']);

/**
 * One band of a slab-based deduction.
 *
 * `toAmount` null means "and above". `amount` is a flat charge for the band
 * (how professional tax works); `percent` is a rate on the part of income
 * inside the band (how income tax works). A band uses one or the other.
 */
export interface StatutorySlab {
  fromAmount: number;
  toAmount: number | null;
  amount?: number;
  percent?: number;
}

export const statutoryRates = pgTable(
  'hr_statutory_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    statutoryType: statutoryTypeEnum('statutory_type').notNull(),

    /** Which state's rules these are, for the ones that vary by state (PT, LWF). */
    stateCode: varchar('state_code', { length: 10 }),

    effectiveFrom: date('effective_from').notNull(),
    /** Null while these are the rates in force. */
    effectiveTo: date('effective_to'),

    /* ---- percentage-based deductions (PF, ESI) ---- */
    employeeRate: numeric('employee_rate', { precision: 6, scale: 3 }),
    employerRate: numeric('employer_rate', { precision: 6, scale: 3 }),
    /**
     * The wage above which contributions stop growing.
     *
     * Whether a contribution is capped at the ceiling or simply calculated on
     * actual wages is itself a policy choice, so `capAtCeiling` says which.
     */
    wageCeiling: numeric('wage_ceiling', { precision: 12, scale: 2 }),
    capAtCeiling: boolean('cap_at_ceiling').default(true).notNull(),
    /** Above this wage the deduction does not apply at all (how ESI eligibility works). */
    eligibilityCeiling: numeric('eligibility_ceiling', { precision: 12, scale: 2 }),

    /* ---- slab-based deductions (PT, TDS) ---- */
    slabs: jsonb('slabs').$type<StatutorySlab[]>().default([]).notNull(),
    /**
     * Months that charge a different flat amount, keyed by month number.
     *
     * Several states levy a higher professional tax in one month of the year;
     * without this the only way to express that is a slab table per month.
     */
    monthOverrides: jsonb('month_overrides').$type<Record<string, number>>().default({}).notNull(),
    /** Subtracted from annual income before the slabs are applied (TDS). */
    standardDeduction: numeric('standard_deduction', { precision: 12, scale: 2 }),

    /** Rounding applied to the computed amount. 1 = whole rupees. */
    rounding: numeric('rounding', { precision: 6, scale: 2 }).default('1').notNull(),

    notes: text('notes'),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_statutory_rates_tenant_idx').on(table.tenantId),
    index('hr_statutory_rates_lookup_idx').on(table.tenantId, table.statutoryType, table.effectiveFrom),
    /*
     * One open rate per type per state. Two overlapping "current" rates would
     * make what gets deducted depend on row order.
     */
    uniqueIndex('hr_statutory_rates_current_idx')
      .on(table.tenantId, table.statutoryType, sql`coalesce(state_code, '')`)
      .where(sql`effective_to is null and deleted_at is null`),
  ],
);

/**
 * Whether each statutory deduction applies to this tenant at all.
 *
 * Separate from whether a rate exists, because "we are not covered by ESI" and
 * "somebody has not entered the ESI rate yet" are different situations and only
 * one of them is a problem. The payroll run's validation can then say exactly
 * which it is looking at.
 */
export const statutorySettings = pgTable(
  'hr_statutory_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    pfEnabled: boolean('pf_enabled').default(false).notNull(),
    esiEnabled: boolean('esi_enabled').default(false).notNull(),
    ptEnabled: boolean('pt_enabled').default(false).notNull(),
    tdsEnabled: boolean('tds_enabled').default(false).notNull(),
    lwfEnabled: boolean('lwf_enabled').default(false).notNull(),

    /** The state whose PT and LWF rules apply, unless an employee overrides it. */
    defaultStateCode: varchar('default_state_code', { length: 10 }),

    /* Registration numbers, printed on returns and payslips. */
    pfEstablishmentCode: varchar('pf_establishment_code', { length: 50 }),
    esiEstablishmentCode: varchar('esi_establishment_code', { length: 50 }),
    tanNumber: varchar('tan_number', { length: 20 }),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('hr_statutory_settings_tenant_idx').on(table.tenantId)],
);

/**
 * Which statutory forms/registers apply to this tenant — spec's explicit ask:
 * "do not assume every form applies to every establishment." `establishmentType`
 * is free text the tenant names themselves (e.g. "Shops & Establishment",
 * "Factory"), not a hardcoded enum, because what an establishment is called and
 * which forms follow from it is a legal classification that varies by state and
 * changes by legislation — exactly the same reasoning `statutoryRates` above
 * already applies to numeric rates, now applied to which forms exist at all.
 *
 * `reportId` links to an `HrReportSpec.id` (tabular registers, e.g.
 * 'salary-register'); `documentType` links to the document-template engine
 * (printable prescribed forms, e.g. 'PAYSLIP' for Form-T). A row can carry
 * either, both, or neither (informational-only, e.g. a register kept on paper).
 */
export const statutoryFormApplicability = pgTable(
  'hr_statutory_form_applicability',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    establishmentType: varchar('establishment_type', { length: 150 }).notNull(),
    actName: varchar('act_name', { length: 255 }).notNull(),
    ruleReference: varchar('rule_reference', { length: 150 }),
    formCode: varchar('form_code', { length: 50 }).notNull(),
    formName: varchar('form_name', { length: 200 }).notNull(),

    reportId: varchar('report_id', { length: 100 }),
    documentType: varchar('document_type', { length: 50 }),
    requiredFieldsNote: text('required_fields_note'),

    effectiveFrom: date('effective_from').notNull(),
    /** Null means still in force. */
    effectiveTo: date('effective_to'),

    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_statutory_form_applicability_tenant_idx').on(table.tenantId),
    index('hr_statutory_form_applicability_effective_idx').on(table.tenantId, table.effectiveFrom, table.effectiveTo),
  ],
);
