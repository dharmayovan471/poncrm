import { and, asc, count, eq, ilike, isNull, ne, or, type SQL } from 'drizzle-orm';
import { masterConfig, type CreateLookupInput, type MasterType, type UpdateLookupInput } from '@pon/shared';
import {
  accountGroups,
  activityTypes,
  attendanceStatuses,
  attendanceTypes,
  bankAccountTypes,
  brands,
  campaignTypes,
  costCenters,
  customerOrigins,
  customerSectors,
  customerTypes,
  db,
  deliveryPriorities,
  deliveryStatuses,
  deliveryTypes,
  departments,
  designations,
  discountTypes,
  dispatchReasons,
  documentTypes,
  employeeCategories,
  employeeTypes,
  employmentStatuses,
  employmentTypes,
  exitReasons,
  exitTypes,
  expenseCategories,
  goodsReceiptNotes,
  grades,
  grnTypes,
  holidayTypes,
  incomeCategories,
  industries,
  joiningTypes,
  leadSources,
  leadTemperatures,
  leaveReasons,
  leaveTypes,
  locations,
  lostReasons,
  marketingChannels,
  notificationTypes,
  openingStockTypes,
  overtimeTypes,
  payrollFrequencies,
  productCategories,
  productModels,
  productTypes,
  products,
  profitCenters,
  purchaseInvoiceTypes,
  purchaseInvoices,
  purchaseRequestTypes,
  purchaseRequisitions,
  quotationTypes,
  quotations,
  saleOrderTypes,
  saleOrders,
  salesTeams,
  shifts,
  shiftTypes,
  shipmentStatuses,
  shipmentTypes,
  shippingAddressTypes,
  stockAdjustmentReasons,
  supplierCategories,
  supplierTypes,
  taxCategories,
  taxGroups,
  territories,
  uoms,
  vehicleTypes,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

/**
 * The Setup Master Wizard's generic registry — one implementation for every
 * "simple" master (code / name / description / isActive, tenant-scoped,
 * soft-deleted) instead of dozens of near-identical services. Started as
 * Purchase's six lookups; the shape/permission/label metadata now lives in
 * `@pon/shared`'s MASTER_REGISTRY (the single source of truth reused by the
 * API route AND the Angular MasterTableComponent) — this file only supplies
 * the actual Drizzle table objects, which can't live in the shared package.
 */
/** Exported for setup-progress.service.ts, which needs to iterate every registry table to compute live completion — nothing else outside this file should reach into it directly. */
export const LOOKUP_TABLES_FOR_PROGRESS = {
  // Organization & Common
  locations,
  departments,
  uoms,
  'tax-groups': taxGroups,
  // CRM
  'lead-sources': leadSources,
  'lead-temperatures': leadTemperatures,
  'customer-types': customerTypes,
  'customer-origins': customerOrigins,
  'customer-sectors': customerSectors,
  industries,
  'activity-types': activityTypes,
  'lost-reasons': lostReasons,
  'product-types': productTypes,
  territories,
  'sales-teams': salesTeams,
  'product-categories': productCategories,
  // Marketing
  'campaign-types': campaignTypes,
  'marketing-channels': marketingChannels,
  // Sales
  'quotation-types': quotationTypes,
  'sale-order-types': saleOrderTypes,
  'discount-types': discountTypes,
  'tax-categories': taxCategories,
  // Purchase
  'supplier-categories': supplierCategories,
  'supplier-types': supplierTypes,
  'purchase-request-types': purchaseRequestTypes,
  'grn-types': grnTypes,
  'purchase-invoice-types': purchaseInvoiceTypes,
  // Product & Inventory
  brands,
  'product-models': productModels,
  'stock-adjustment-reasons': stockAdjustmentReasons,
  'opening-stock-types': openingStockTypes,
  // Logistics
  'delivery-types': deliveryTypes,
  'shipment-types': shipmentTypes,
  'vehicle-types': vehicleTypes,
  'delivery-statuses': deliveryStatuses,
  'shipment-statuses': shipmentStatuses,
  'dispatch-reasons': dispatchReasons,
  'delivery-priorities': deliveryPriorities,
  'shipping-address-types': shippingAddressTypes,
  // HRMS
  'employee-types': employeeTypes,
  'employee-categories': employeeCategories,
  designations,
  grades,
  'employment-statuses': employmentStatuses,
  'joining-types': joiningTypes,
  shifts,
  'leave-types': leaveTypes,
  'leave-reasons': leaveReasons,
  'attendance-statuses': attendanceStatuses,
  'attendance-types': attendanceTypes,
  'overtime-types': overtimeTypes,
  'payroll-frequencies': payrollFrequencies,
  'bank-account-types': bankAccountTypes,
  'shift-types': shiftTypes,
  'holiday-types': holidayTypes,
  'document-types': documentTypes,
  'employment-types': employmentTypes,
  'exit-reasons': exitReasons,
  'exit-types': exitTypes,
  // Finance
  'account-groups': accountGroups,
  'expense-categories': expenseCategories,
  'income-categories': incomeCategories,
  'cost-centers': costCenters,
  'profit-centers': profitCenters,
  // Administration
  'notification-types': notificationTypes,
} as const;

const LOOKUP_TABLES = LOOKUP_TABLES_FOR_PROGRESS;

export type LookupType = MasterType;

export function isLookupType(value: string): value is LookupType {
  return value in LOOKUP_TABLES;
}

export function lookupPermissions(type: LookupType) {
  const config = masterConfig(type);
  if (!config) throw new Error(`No MASTER_REGISTRY entry for "${type}"`);
  return { view: config.viewPermission, create: config.managePermission, edit: config.managePermission, remove: config.managePermission };
}

/** Human label used in error messages and audit entries. */
export function lookupLabel(type: LookupType): string {
  return masterConfig(type)?.label ?? type;
}

const supportsParent = (type: LookupType) => masterConfig(type)?.supportsParent === true;
const supportsRate = (type: LookupType) => masterConfig(type)?.supportsRate === true;
const supportsBehaviour = (type: LookupType) => masterConfig(type)?.supportsBehaviour === true;
const supportsSortOrder = (type: LookupType) => masterConfig(type)?.shape === 'system';

export interface LookupListQuery {
  search?: string;
  isActive?: boolean;
  page: number;
  pageSize: number;
}

export async function listLookups(type: LookupType, tenantId: string, query: LookupListQuery) {
  const table = LOOKUP_TABLES[type];
  const conditions: SQL[] = [eq(table.tenantId, tenantId), isNull(table.deletedAt)];
  if (query.search) {
    conditions.push(or(ilike(table.name, `%${query.search}%`), ilike(table.code, `%${query.search}%`))!);
  }
  if (query.isActive !== undefined) conditions.push(eq(table.isActive, query.isActive));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db.select().from(table).where(where).orderBy(asc(table.name)).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(table).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getLookupById(type: LookupType, tenantId: string, id: string) {
  const table = LOOKUP_TABLES[type];
  const [row] = await db
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.tenantId, tenantId), isNull(table.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError(lookupLabel(type));
  return row;
}

async function assertCodeAvailable(type: LookupType, tenantId: string, code: string, excludeId?: string) {
  const table = LOOKUP_TABLES[type];
  const conditions: SQL[] = [eq(table.tenantId, tenantId), eq(table.code, code), isNull(table.deletedAt)];
  if (excludeId) conditions.push(ne(table.id, excludeId));
  const [existing] = await db.select({ id: table.id }).from(table).where(and(...conditions)).limit(1);
  if (existing) throw new ConflictError(`${lookupLabel(type)} code "${code}" is already in use`);
}

/** Drops fields the target table doesn't have (parentId / ratePercent / sortOrder are table-specific). */
function shapeValues(type: LookupType, input: CreateLookupInput | UpdateLookupInput) {
  const values: Record<string, unknown> = {
    code: input.code,
    name: input.name,
    description: input.description || undefined,
    isActive: input.isActive,
  };
  if (supportsParent(type) && input.parentId !== undefined) values['parentId'] = input.parentId || null;
  if (supportsRate(type) && input.ratePercent !== undefined) values['ratePercent'] = input.ratePercent.toString();
  if (supportsSortOrder(type) && input.sortOrder !== undefined) values['sortOrder'] = input.sortOrder;
  if (supportsBehaviour(type) && input.behaviour !== undefined) values['behaviour'] = input.behaviour;
  for (const key of Object.keys(values)) {
    if (values[key] === undefined) delete values[key];
  }
  return values;
}

export async function createLookup(type: LookupType, tenantId: string, input: CreateLookupInput, createdBy: string) {
  await assertCodeAvailable(type, tenantId, input.code);
  const table = LOOKUP_TABLES[type];

  const [row] = await db
    .insert(table)
    .values({ ...shapeValues(type, input), tenantId, createdBy } as typeof table.$inferInsert)
    .returning();
  if (!row) throw new Error(`Failed to create ${lookupLabel(type).toLowerCase()}`);
  return row;
}

export async function updateLookup(type: LookupType, tenantId: string, id: string, input: UpdateLookupInput, updatedBy: string) {
  const existing = await getLookupById(type, tenantId, id);
  if (input.code && input.code !== existing.code) await assertCodeAvailable(type, tenantId, input.code, id);

  // A category cannot be its own parent, which would orphan the tree.
  if (supportsParent(type) && input.parentId === id) {
    throw new ConflictError('A category cannot be its own parent');
  }

  const table = LOOKUP_TABLES[type];
  const [updated] = await db
    .update(table)
    .set({ ...shapeValues(type, input), updatedBy, updatedAt: new Date() })
    .where(and(eq(table.id, id), eq(table.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/**
 * Known nullable FK references onto Setup-Master lookups added this phase.
 * Everything else in the registry has nothing pointing at it yet (pure
 * lookups with no referencing column), so there is genuinely nothing to
 * protect against for those — this map covers exactly the real cases, one
 * small type-safe check function per case rather than a generically-typed
 * table/column descriptor (Drizzle's table types don't unify cleanly enough
 * for that to stay type-safe across unrelated tables).
 */
const REFERENCE_CHECKS: Partial<Record<LookupType, (tenantId: string, id: string) => Promise<string | null>>> = {
  'quotation-types': async (tenantId, id) => {
    const [row] = await db.select({ id: quotations.id }).from(quotations).where(and(eq(quotations.quotationTypeId, id), eq(quotations.tenantId, tenantId))).limit(1);
    return row ? 'quotations' : null;
  },
  'sale-order-types': async (tenantId, id) => {
    const [row] = await db.select({ id: saleOrders.id }).from(saleOrders).where(and(eq(saleOrders.orderTypeId, id), eq(saleOrders.tenantId, tenantId))).limit(1);
    return row ? 'sale orders' : null;
  },
  'purchase-request-types': async (tenantId, id) => {
    const [row] = await db.select({ id: purchaseRequisitions.id }).from(purchaseRequisitions).where(and(eq(purchaseRequisitions.requestTypeId, id), eq(purchaseRequisitions.tenantId, tenantId))).limit(1);
    return row ? 'purchase requisitions' : null;
  },
  'grn-types': async (tenantId, id) => {
    const [row] = await db.select({ id: goodsReceiptNotes.id }).from(goodsReceiptNotes).where(and(eq(goodsReceiptNotes.grnTypeId, id), eq(goodsReceiptNotes.tenantId, tenantId))).limit(1);
    return row ? 'GRNs' : null;
  },
  'purchase-invoice-types': async (tenantId, id) => {
    const [row] = await db.select({ id: purchaseInvoices.id }).from(purchaseInvoices).where(and(eq(purchaseInvoices.invoiceTypeId, id), eq(purchaseInvoices.tenantId, tenantId))).limit(1);
    return row ? 'purchase invoices' : null;
  },
  'product-models': async (tenantId, id) => {
    const [row] = await db.select({ id: products.id }).from(products).where(and(eq(products.modelId, id), eq(products.tenantId, tenantId))).limit(1);
    return row ? 'products' : null;
  },
};

export async function deleteLookup(type: LookupType, tenantId: string, id: string, deletedBy: string) {
  const existing = await getLookupById(type, tenantId, id);

  const referencedBy = await REFERENCE_CHECKS[type]?.(tenantId, id);
  if (referencedBy) {
    throw new ConflictError(`${lookupLabel(type)} "${existing.code}" is still used by existing ${referencedBy} — deactivate it instead of deleting`);
  }

  const table = LOOKUP_TABLES[type];
  await db
    .update(table)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(table.id, id), eq(table.tenantId, tenantId)));
  return existing;
}

/** Audit entity name, e.g. `SUPPLIER_CATEGORY`. */
export function lookupEntity(type: LookupType): string {
  return type.replace(/-/g, '_').toUpperCase();
}
