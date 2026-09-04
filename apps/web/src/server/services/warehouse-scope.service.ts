import { and, eq } from 'drizzle-orm';
import type { AssignWarehouseScopeInput } from '@pon/shared';
import { db, users, warehouseUserScope, warehouses } from '../db';
import { ForbiddenError, NotFoundError } from '@/lib/http';
import { RequestContext } from '../context/request-context';

/**
 * A user restricted to specific warehouses must not see or act on any other
 * warehouse — resolved from the JWT (set at login/refresh, see
 * auth.service.ts's resolveWarehouseScope), never trusted from a client
 * filter. Absent scope on the token (older sessions, or SUPER_ADMIN) means
 * unrestricted, matching how `permissions` already behaves.
 */
export function getWarehouseScope(): { unrestricted: boolean; warehouseIds: string[] } {
  const store = RequestContext.current();
  if (store.warehouseAccessMode !== 'SPECIFIC') return { unrestricted: true, warehouseIds: [] };
  return { unrestricted: false, warehouseIds: store.warehouseIds ?? [] };
}

export function assertWarehouseInScope(warehouseId: string): void {
  const scope = getWarehouseScope();
  if (!scope.unrestricted && !scope.warehouseIds.includes(warehouseId)) {
    throw new ForbiddenError('WAREHOUSE_OUT_OF_SCOPE');
  }
}

export async function getUserWarehouseScope(tenantId: string, userId: string) {
  const user = await db.query.users.findFirst({ where: and(eq(users.id, userId), eq(users.tenantId, tenantId)) });
  if (!user) throw new NotFoundError('User');

  const rows = await db
    .select({ warehouseId: warehouseUserScope.warehouseId })
    .from(warehouseUserScope)
    .where(and(eq(warehouseUserScope.tenantId, tenantId), eq(warehouseUserScope.userId, userId)));

  return { warehouseAccessMode: user.warehouseAccessMode, warehouseIds: rows.map((r) => r.warehouseId) };
}

/** Replaces a user's warehouse scope wholesale — the small assignment list is easier to reason about as "the new set" than as an incremental diff. */
export async function assignUserWarehouseScope(
  tenantId: string,
  userId: string,
  input: AssignWarehouseScopeInput,
  updatedBy: string,
) {
  const user = await db.query.users.findFirst({ where: and(eq(users.id, userId), eq(users.tenantId, tenantId)) });
  if (!user) throw new NotFoundError('User');

  if (input.warehouseAccessMode === 'SPECIFIC' && input.warehouseIds.length > 0) {
    const owned = await db
      .select({ id: warehouses.id })
      .from(warehouses)
      .where(eq(warehouses.tenantId, tenantId));
    const ownedIds = new Set(owned.map((w) => w.id));
    const foreign = input.warehouseIds.filter((id) => !ownedIds.has(id));
    if (foreign.length > 0) throw new NotFoundError('Warehouse');
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ warehouseAccessMode: input.warehouseAccessMode, updatedBy, updatedAt: new Date() })
      .where(eq(users.id, userId));

    await tx.delete(warehouseUserScope).where(and(eq(warehouseUserScope.tenantId, tenantId), eq(warehouseUserScope.userId, userId)));

    if (input.warehouseAccessMode === 'SPECIFIC' && input.warehouseIds.length > 0) {
      await tx
        .insert(warehouseUserScope)
        .values(input.warehouseIds.map((warehouseId) => ({ tenantId, userId, warehouseId })));
    }
  });

  return getUserWarehouseScope(tenantId, userId);
}
