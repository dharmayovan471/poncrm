import { and, asc, count, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { CreateRoleInput, RoleListQuery, SetRolePermissionsInput, UpdateRoleInput } from '@pon/shared';
import { db, permissions, rolePermissions, roles, userRoles } from '../db';
import { ConflictError, isUniqueViolation, NotFoundError } from '@/lib/http';

/**
 * Tenant role and permission administration.
 *
 * `TENANT` is the one module excluded from what a tenant can grant. Those
 * codes govern platform-level tenant lifecycle (activate, suspend, archive a
 * tenant) and are meaningless — or worse, misleading — inside a tenant's own
 * role editor. Everything else in the catalog is fair game.
 */
const ASSIGNABLE_MODULE_EXCLUSIONS = new Set(['TENANT']);

export async function listAssignablePermissions() {
  const { PERMISSION_CATALOG } = await import('@pon/shared');
  return PERMISSION_CATALOG.filter((p) => !ASSIGNABLE_MODULE_EXCLUSIONS.has(p.module));
}

/**
 * A role belongs to this tenant, or is a global system role — TENANT_ADMIN is
 * seeded once with `tenant_id = null` and shared by every tenant, not one row
 * per tenant. Filtering on this tenant's id alone would hide it entirely.
 */
function ownedByTenantOrGlobal(tenantId: string) {
  return or(eq(roles.tenantId, tenantId), isNull(roles.tenantId))!;
}

export async function listRoles(tenantId: string, query: RoleListQuery) {
  const conditions: SQL[] = [ownedByTenantOrGlobal(tenantId)];
  if (query.search) {
    conditions.push(or(ilike(roles.name, `%${query.search}%`), ilike(roles.code, `%${query.search}%`))!);
  }
  const where = and(...conditions);

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        role: roles,
        permissionCount: sql<number>`(
          select count(*)::int from role_permissions rp where rp.role_id = roles.id
        )`,
        // Scoped by the member's own tenant, not just the role — TENANT_ADMIN
        // is one global row, and an unscoped count here would show every
        // tenant's admins as belonging to this tenant's role.
        memberCount: sql<number>`(
          select count(*)::int from user_roles ur
          join users u on u.id = ur.user_id
          where ur.role_id = roles.id and u.tenant_id = ${tenantId}
        )`,
      })
      .from(roles)
      .where(where)
      .orderBy(asc(roles.name))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(roles).where(where),
  ]);

  const items = rows.map(({ role, permissionCount, memberCount }) => ({ ...role, permissionCount, memberCount }));
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getRoleById(tenantId: string, id: string) {
  const [role] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.id, id), ownedByTenantOrGlobal(tenantId)))
    .limit(1);
  if (!role) throw new NotFoundError('Role');

  const grantedRows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .where(eq(rolePermissions.roleId, id));

  return { ...role, permissionCodes: grantedRows.map((r) => r.code) };
}

export async function createRole(tenantId: string, input: CreateRoleInput) {
  try {
    const [role] = await db
      .insert(roles)
      .values({ tenantId, code: input.code, name: input.name, isSystem: false })
      .returning();
    if (!role) throw new ConflictError('Failed to create role');
    return role;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`A role with code ${input.code} already exists`);
    throw error;
  }
}

/** The system role's own permission set is managed by seeding, not this API. */
function assertEditable(role: { isSystem: boolean; code: string }) {
  if (role.isSystem) {
    throw new ConflictError(`${role.code} is a system role and cannot be edited here`);
  }
}

export async function updateRole(tenantId: string, id: string, input: UpdateRoleInput) {
  const existing = await getRoleById(tenantId, id);
  assertEditable(existing);

  const [updated] = await db
    .update(roles)
    .set({ name: input.name })
    .where(and(eq(roles.id, id), eq(roles.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/**
 * Replaces a role's full permission set in one transaction.
 *
 * Unknown codes and platform-only ones are rejected up front rather than
 * silently dropped — a role editor that quietly ignores half of what was
 * submitted would leave someone believing they had granted more than they did.
 */
export async function setRolePermissions(tenantId: string, id: string, input: SetRolePermissionsInput) {
  const existing = await getRoleById(tenantId, id);
  assertEditable(existing);

  const codes = [...new Set(input.permissionCodes)];
  if (codes.length === 0) {
    await db.delete(rolePermissions).where(eq(rolePermissions.roleId, id));
    return { ...existing, permissionCodes: [] };
  }

  const assignable = await listAssignablePermissions();
  const assignableCodes = new Set(assignable.map((p) => p.code));
  const invalid = codes.filter((c) => !assignableCodes.has(c as never));
  if (invalid.length > 0) {
    throw new ConflictError(`Not assignable: ${invalid.join(', ')}`);
  }

  const rows = await db
    .select({ id: permissions.id, code: permissions.code })
    .from(permissions)
    .where(inArray(permissions.code, codes));
  if (rows.length !== codes.length) throw new ConflictError('One or more permissions do not exist');

  await db.transaction(async (tx) => {
    await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, id));
    await tx.insert(rolePermissions).values(rows.map((r) => ({ roleId: id, permissionId: r.id })));
  });

  return { ...existing, permissionCodes: rows.map((r) => r.code) };
}

/**
 * Refuses to delete a role that still has members — a role deletion is not a
 * user deletion, and silently unassigning everyone as a side effect would be
 * a bigger action than the one actually requested.
 */
export async function deleteRole(tenantId: string, id: string) {
  const existing = await getRoleById(tenantId, id);
  assertEditable(existing);

  const [row] = await db
    .select({ memberCount: sql<number>`count(*)::int` })
    .from(userRoles)
    .where(eq(userRoles.roleId, id));
  const memberCount = row?.memberCount ?? 0;
  if (memberCount > 0) {
    throw new ConflictError(`${memberCount} user(s) still hold this role. Reassign them first.`);
  }

  await db.delete(roles).where(and(eq(roles.id, id), eq(roles.tenantId, tenantId)));
  return existing;
}
