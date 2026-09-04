import { and, asc, count, desc, eq, ilike, inArray, isNull, ne, or } from 'drizzle-orm';
import type { CreateWarehouseInput, StockTxnType, UpdateWarehouseInput, WarehouseListQuery, WarehouseType } from '@pon/shared';
import { db, warehouses } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { getWarehouseScope } from './warehouse-scope.service';

/**
 * Warehouse Type is not cosmetic — it constrains which transaction types are
 * valid against a warehouse (spec: a Sale Order cannot dispatch from a
 * RAW_MATERIAL warehouse; WIP is an intermediate holding stage, not a
 * purchasing or selling destination). Kept as a small, real, explicit matrix
 * rather than a generic rules engine — FINISHED_GOODS/DISTRIBUTION allow
 * everything on the trading side since that's the common case, not an edge
 * case needing a flag.
 */
const DISALLOWED_TXN_TYPES: Partial<Record<WarehouseType, StockTxnType[]>> = {
  RAW_MATERIAL: ['SALES_ISSUE', 'SALES_RETURN'],
  WIP: ['SALES_ISSUE', 'SALES_RETURN', 'PURCHASE_RECEIPT', 'PURCHASE_RETURN'],
};

export function assertWarehouseTypeAllowsTransaction(warehouseType: WarehouseType, txnType: StockTxnType): void {
  const disallowed = DISALLOWED_TXN_TYPES[warehouseType];
  if (disallowed?.includes(txnType)) {
    throw new ConflictError(
      `${txnType.replace(/_/g, ' ')} is not allowed against a ${warehouseType.replace(/_/g, ' ')} warehouse`,
    );
  }
}

function notDeleted() {
  return isNull(warehouses.deletedAt);
}

async function assertCodeAvailable(tenantId: string, code: string, excludeId?: string) {
  const conditions = [eq(warehouses.tenantId, tenantId), eq(warehouses.code, code), notDeleted()];
  if (excludeId) conditions.push(ne(warehouses.id, excludeId));
  if (await db.query.warehouses.findFirst({ where: and(...conditions) })) {
    throw new ConflictError(`Warehouse code "${code}" is already in use`);
  }
}

export async function listWarehouses(tenantId: string, query: WarehouseListQuery) {
  const conditions = [eq(warehouses.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(or(ilike(warehouses.name, `%${query.search}%`), ilike(warehouses.code, `%${query.search}%`))!);
  }
  if (query.branchId) conditions.push(eq(warehouses.branchId, query.branchId));
  if (query.warehouseType) conditions.push(eq(warehouses.warehouseType, query.warehouseType));
  if (query.isActive !== undefined) conditions.push(eq(warehouses.isActive, query.isActive));
  const scope = getWarehouseScope();
  if (!scope.unrestricted) conditions.push(inArray(warehouses.id, scope.warehouseIds));
  const where = and(...conditions);

  const sortColumn = { name: warehouses.name, code: warehouses.code, createdAt: warehouses.createdAt }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db.select().from(warehouses).where(where).orderBy(orderBy).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(warehouses).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getWarehouseById(tenantId: string, id: string) {
  const warehouse = await db.query.warehouses.findFirst({
    where: and(eq(warehouses.id, id), eq(warehouses.tenantId, tenantId), notDeleted()),
  });
  if (!warehouse) throw new NotFoundError('Warehouse');

  // update/delete both read through here first, so this single check covers them too.
  const scope = getWarehouseScope();
  if (!scope.unrestricted && !scope.warehouseIds.includes(id)) throw new NotFoundError('Warehouse');

  return warehouse;
}

export async function createWarehouse(tenantId: string, input: CreateWarehouseInput, createdBy: string) {
  await assertCodeAvailable(tenantId, input.code);
  const { capacity, ...rest } = input;
  const [warehouse] = await db
    .insert(warehouses)
    .values({ ...rest, tenantId, capacity: capacity !== undefined ? capacity.toString() : undefined, createdBy })
    .returning();
  if (!warehouse) throw new Error('Failed to create warehouse');
  return warehouse;
}

export async function updateWarehouse(tenantId: string, id: string, input: UpdateWarehouseInput, updatedBy: string) {
  const existing = await getWarehouseById(tenantId, id);
  if (input.code && input.code !== existing.code) await assertCodeAvailable(tenantId, input.code, id);

  const { capacity, ...rest } = input;
  const [updated] = await db
    .update(warehouses)
    .set({
      ...rest,
      capacity: capacity !== undefined ? capacity.toString() : undefined,
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(warehouses.id, id), eq(warehouses.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteWarehouse(tenantId: string, id: string, deletedBy: string) {
  const existing = await getWarehouseById(tenantId, id);
  await db
    .update(warehouses)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(warehouses.id, id), eq(warehouses.tenantId, tenantId)));
  return existing;
}
