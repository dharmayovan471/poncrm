import { and, count, eq, isNull } from 'drizzle-orm';
import { mastersForModule, SETUP_MODULES, type SetupModule } from '@pon/shared';
import {
  banks,
  chartOfAccounts,
  customers,
  db,
  drivers,
  financialYears,
  products,
  suppliers,
  templates,
  tenantSetupState,
  transporters,
  users,
  vehicles,
  warehouses,
} from '../db';
import { isLookupType, LOOKUP_TABLES_FOR_PROGRESS } from './lookup.service';

/**
 * Anchor checks for the "complex" masters that live outside the generic
 * registry (Customer, Supplier, Product, Warehouse, Financial Year, Users) —
 * one real, cheap existence query per module, added to that module's
 * registry-master count so completion isn't blind to the screens the wizard
 * only links to rather than hosts inline.
 */
const ANCHOR_CHECKS: Partial<Record<SetupModule, (tenantId: string) => Promise<boolean>>> = {
  organization: async (tenantId) => {
    const [row] = await db.select({ id: financialYears.id }).from(financialYears).where(and(eq(financialYears.tenantId, tenantId), eq(financialYears.isCurrent, true))).limit(1);
    return !!row;
  },
  crm: async (tenantId) => {
    const [row] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.tenantId, tenantId), isNull(customers.deletedAt))).limit(1);
    return !!row;
  },
  purchase: async (tenantId) => {
    const [row] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.tenantId, tenantId)).limit(1);
    return !!row;
  },
  inventory: async (tenantId) => {
    const [p] = await db.select({ id: products.id }).from(products).where(and(eq(products.tenantId, tenantId), isNull(products.deletedAt))).limit(1);
    const [w] = await db.select({ id: warehouses.id }).from(warehouses).where(and(eq(warehouses.tenantId, tenantId), isNull(warehouses.deletedAt))).limit(1);
    return !!p && !!w;
  },
  logistics: async (tenantId) => {
    const [t] = await db.select({ id: transporters.id }).from(transporters).where(and(eq(transporters.tenantId, tenantId), isNull(transporters.deletedAt))).limit(1);
    const [v] = await db.select({ id: vehicles.id }).from(vehicles).where(and(eq(vehicles.tenantId, tenantId), isNull(vehicles.deletedAt))).limit(1);
    const [d] = await db.select({ id: drivers.id }).from(drivers).where(and(eq(drivers.tenantId, tenantId), isNull(drivers.deletedAt))).limit(1);
    return !!t && !!v && !!d;
  },
  finance: async (tenantId) => {
    const [c] = await db.select({ id: chartOfAccounts.id }).from(chartOfAccounts).where(and(eq(chartOfAccounts.tenantId, tenantId), isNull(chartOfAccounts.deletedAt))).limit(1);
    const [b] = await db.select({ id: banks.id }).from(banks).where(and(eq(banks.tenantId, tenantId), isNull(banks.deletedAt))).limit(1);
    return !!c && !!b;
  },
  administration: async (tenantId) => {
    const [row] = await db.select({ id: templates.id }).from(templates).where(and(eq(templates.tenantId, tenantId), isNull(templates.deletedAt))).limit(1);
    const usersCount = (await db.select({ total: count() }).from(users).where(and(eq(users.tenantId, tenantId), isNull(users.deletedAt))))[0]?.total ?? 0;
    return !!row && usersCount > 1;
  },
};

export interface ModuleProgress {
  module: SetupModule;
  configured: number;
  total: number;
  percent: number;
}

/**
 * Completion is computed live from real data every time — never cached or
 * separately stored, so it can never drift from what's actually configured.
 * A registry master counts as "configured" once it has at least one active
 * row; each module also carries one anchor check for the complex masters
 * the wizard only links to (Customer, Supplier, Product+Warehouse, etc.).
 */
export async function getSetupProgress(tenantId: string): Promise<{ overall: number; modules: ModuleProgress[] }> {
  const modules: ModuleProgress[] = [];

  for (const module of SETUP_MODULES) {
    const masters = mastersForModule(module);
    let configured = 0;
    for (const master of masters) {
      if (!isLookupType(master.type)) continue;
      const table = LOOKUP_TABLES_FOR_PROGRESS[master.type];
      const [row] = await db.select({ id: table.id }).from(table).where(and(eq(table.tenantId, tenantId), eq(table.isActive, true), isNull(table.deletedAt))).limit(1);
      if (row) configured += 1;
    }

    let total = masters.length;
    const anchor = ANCHOR_CHECKS[module];
    if (anchor) {
      total += 1;
      if (await anchor(tenantId)) configured += 1;
    }

    const percent = total > 0 ? Math.round((configured / total) * 100) : 100;
    modules.push({ module, configured, total, percent });
  }

  const overall = modules.length > 0 ? Math.round(modules.reduce((sum, m) => sum + m.percent, 0) / modules.length) : 100;
  return { overall, modules };
}

export async function getLastVisitedStep(tenantId: string): Promise<string | null> {
  const [row] = await db.select({ lastVisitedStep: tenantSetupState.lastVisitedStep }).from(tenantSetupState).where(eq(tenantSetupState.tenantId, tenantId)).limit(1);
  return row?.lastVisitedStep ?? null;
}

export async function setLastVisitedStep(tenantId: string, step: string): Promise<void> {
  await db
    .insert(tenantSetupState)
    .values({ tenantId, lastVisitedStep: step })
    .onConflictDoUpdate({ target: tenantSetupState.tenantId, set: { lastVisitedStep: step, updatedAt: new Date() } });
}
