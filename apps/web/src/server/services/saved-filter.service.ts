import { and, desc, eq, isNull } from 'drizzle-orm';
import type { CreateSavedFilterInput, DashboardKey } from '@pon/shared';
import { db, savedDashboardFilters } from '../db';
import { NotFoundError } from '@/lib/http';

/**
 * Named, replayable dashboard filter sets (spec: "Lead & CRM Dashboard —
 * Filter Enhancement", §6 "Save Filter").
 *
 * Private to the user who saved it — a personal shortcut, not a tenant-wide
 * view, so every query is scoped by `userId` as well as `tenantId` and
 * carries no permission check beyond being signed in.
 */

export async function listSavedFilters(tenantId: string, userId: string, dashboardKey: DashboardKey) {
  return db
    .select({
      id: savedDashboardFilters.id,
      name: savedDashboardFilters.name,
      filters: savedDashboardFilters.filters,
      createdAt: savedDashboardFilters.createdAt,
      updatedAt: savedDashboardFilters.updatedAt,
    })
    .from(savedDashboardFilters)
    .where(
      and(
        eq(savedDashboardFilters.tenantId, tenantId),
        eq(savedDashboardFilters.userId, userId),
        eq(savedDashboardFilters.dashboardKey, dashboardKey),
        isNull(savedDashboardFilters.deletedAt),
      ),
    )
    .orderBy(desc(savedDashboardFilters.updatedAt));
}

/** Saving over an existing name replaces it, rather than accumulating "My View", "My View 2" — the unique index enforces this at the database level too. */
export async function saveFilter(tenantId: string, userId: string, input: CreateSavedFilterInput) {
  const [existing] = await db
    .select({ id: savedDashboardFilters.id })
    .from(savedDashboardFilters)
    .where(
      and(
        eq(savedDashboardFilters.tenantId, tenantId),
        eq(savedDashboardFilters.userId, userId),
        eq(savedDashboardFilters.dashboardKey, input.dashboardKey),
        eq(savedDashboardFilters.name, input.name),
        isNull(savedDashboardFilters.deletedAt),
      ),
    )
    .limit(1);

  if (existing) {
    const [row] = await db
      .update(savedDashboardFilters)
      .set({ filters: input.filters, updatedAt: new Date() })
      .where(eq(savedDashboardFilters.id, existing.id))
      .returning();
    return row!;
  }

  const [row] = await db
    .insert(savedDashboardFilters)
    .values({ tenantId, userId, dashboardKey: input.dashboardKey, name: input.name, filters: input.filters })
    .returning();
  return row!;
}

export async function deleteSavedFilter(tenantId: string, userId: string, id: string) {
  const [existing] = await db
    .select({ id: savedDashboardFilters.id })
    .from(savedDashboardFilters)
    .where(
      and(
        eq(savedDashboardFilters.id, id),
        eq(savedDashboardFilters.tenantId, tenantId),
        eq(savedDashboardFilters.userId, userId),
        isNull(savedDashboardFilters.deletedAt),
      ),
    )
    .limit(1);
  // A saved filter belonging to someone else reads as missing, not forbidden
  // — it is private, so there is nothing to confirm exists.
  if (!existing) throw new NotFoundError('Saved filter');

  await db.update(savedDashboardFilters).set({ deletedAt: new Date() }).where(eq(savedDashboardFilters.id, id));
}

