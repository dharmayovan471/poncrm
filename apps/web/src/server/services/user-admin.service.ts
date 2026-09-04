import { and, asc, count, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import argon2 from 'argon2';
import { SYSTEM_ROLES } from '@pon/shared';
import type {
  CreateTenantUserInput,
  ResetTenantUserPasswordInput,
  SetUserRolesInput,
  TenantUserListQuery,
  UpdateTenantUserInput,
} from '@pon/shared';
import { db, roles, userRoles, users } from '../db';
import { ConflictError, isUniqueViolation, NotFoundError } from '@/lib/http';

function notDeleted() {
  return isNull(users.deletedAt);
}

/**
 * The TENANT_ADMIN role's id.
 *
 * Seeded as a single global row with `tenant_id = null`, shared by every
 * tenant — not one row per tenant. Filtering on this tenant's id would never
 * match it, which would make the last-admin guardrail below a silent no-op:
 * it would always conclude "no admin role exists" and let the last admin be
 * removed.
 */
async function tenantAdminRole() {
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.code, SYSTEM_ROLES.TENANT_ADMIN)).limit(1);
  return role?.id ?? null;
}

/**
 * How many *other* active users in this tenant hold the admin role.
 *
 * Excludes the target explicitly rather than comparing the raw total to 1.
 * Counting the target and then checking `<= 1` breaks the moment they are not
 * currently active themselves — deactivating an admin who is already
 * deactivated, or deleting one who already lost the role, would be refused
 * even though the action changes nothing about how many active admins remain.
 * Excluding them makes the question exactly "does anyone else still hold
 * this after I'm done", which is the thing actually being protected.
 */
async function activeAdminCount(tenantId: string, adminRoleId: string, excludingUserId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${users.id})::int` })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(
      and(
        eq(userRoles.roleId, adminRoleId),
        eq(users.tenantId, tenantId),
        eq(users.isActive, true),
        notDeleted(),
        ne(users.id, excludingUserId),
      ),
    );
  return row?.n ?? 0;
}

export async function listUsers(tenantId: string, query: TenantUserListQuery) {
  const conditions: SQL[] = [eq(users.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(ilike(users.firstName, `%${query.search}%`), ilike(users.lastName, `%${query.search}%`), ilike(users.email, `%${query.search}%`))!,
    );
  }
  if (query.isActive !== undefined) conditions.push(eq(users.isActive, query.isActive));
  if (query.roleId) {
    conditions.push(sql`exists (select 1 from user_roles ur where ur.user_id = ${users.id} and ur.role_id = ${query.roleId})`);
  }
  const where = and(...conditions);

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        user: users,
        roleNames: sql<string[]>`coalesce(array_agg(distinct ${roles.name}) filter (where ${roles.id} is not null), '{}')`,
      })
      .from(users)
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .leftJoin(roles, eq(roles.id, userRoles.roleId))
      .where(where)
      .groupBy(users.id)
      .orderBy(asc(users.firstName), asc(users.lastName))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(users).where(where),
  ]);

  const items = rows.map(({ user, roleNames }) => {
    const { passwordHash: _hash, ...safe } = user;
    return { ...safe, roleNames };
  });
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getUserById(tenantId: string, id: string) {
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, id), eq(users.tenantId, tenantId), notDeleted()))
    .limit(1);
  if (!user) throw new NotFoundError('User');

  const roleRows = await db
    .select({ id: roles.id, code: roles.code, name: roles.name })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(userRoles.userId, id));

  const { passwordHash: _hash, ...safe } = user;
  return { ...safe, roles: roleRows };
}

/**
 * A role is assignable here when it belongs to this tenant, or is a global
 * system role (`tenant_id is null`) — the shape TENANT_ADMIN is seeded in.
 */
async function assertRolesBelongToTenant(tenantId: string, roleIds: string[]) {
  if (roleIds.length === 0) return;
  const rows = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(inArray(roles.id, roleIds), or(eq(roles.tenantId, tenantId), isNull(roles.tenantId))));
  if (rows.length !== new Set(roleIds).size) throw new ConflictError('One or more roles do not exist');
}

export async function createUser(tenantId: string, input: CreateTenantUserInput, createdBy: string) {
  await assertRolesBelongToTenant(tenantId, input.roleIds);

  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          tenantId,
          email: input.email,
          passwordHash: await argon2.hash(input.password),
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone,
          isTenantAdmin: false,
          createdBy,
        })
        .returning();
      if (!user) throw new ConflictError('Failed to create user');

      if (input.roleIds.length > 0) {
        await tx.insert(userRoles).values(input.roleIds.map((roleId) => ({ userId: user.id, roleId })));
      }

      const { passwordHash: _hash, ...safe } = user;
      return safe;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`A user with email ${input.email} already exists`);
    throw error;
  }
}

export async function updateUser(tenantId: string, id: string, input: UpdateTenantUserInput, updatedBy: string, actorId: string) {
  const existing = await getUserById(tenantId, id);

  if (input.isActive === false) {
    if (id === actorId) throw new ConflictError('You cannot deactivate your own account');
    await assertNotLastAdmin(tenantId, id, 'deactivate');
  }

  const [updated] = await db
    .update(users)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(users.id, id), eq(users.tenantId, tenantId)))
    .returning();

  const { passwordHash: _hash, ...safe } = updated!;
  return { before: existing, after: safe };
}

/**
 * Refuses an action that would leave the tenant with no one holding
 * TENANT_ADMIN — the guardrail against a tenant locking itself out of its own
 * administration with no support path back in.
 */
async function assertNotLastAdmin(tenantId: string, userId: string, verb: string) {
  const adminRoleId = await tenantAdminRole();
  if (!adminRoleId) return; // no admin role seeded for this tenant; nothing to protect

  const holdsAdmin = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), eq(userRoles.roleId, adminRoleId)));
  if ((holdsAdmin[0]?.n ?? 0) === 0) return; // this user isn't an admin; the guard doesn't apply

  const remaining = await activeAdminCount(tenantId, adminRoleId, userId);
  if (remaining === 0) {
    throw new ConflictError(`Cannot ${verb} the last active administrator`);
  }
}

export async function setUserRoles(tenantId: string, id: string, input: SetUserRolesInput, actorId: string) {
  const existing = await getUserById(tenantId, id);
  await assertRolesBelongToTenant(tenantId, input.roleIds);

  const adminRoleId = await tenantAdminRole();
  const losingAdmin = adminRoleId && existing.roles.some((r) => r.id === adminRoleId) && !input.roleIds.includes(adminRoleId);
  if (losingAdmin) {
    if (id === actorId) throw new ConflictError('You cannot remove your own administrator role');
    await assertNotLastAdmin(tenantId, id, 'remove the administrator role from');
  }

  await db.transaction(async (tx) => {
    await tx.delete(userRoles).where(eq(userRoles.userId, id));
    if (input.roleIds.length > 0) {
      await tx.insert(userRoles).values(input.roleIds.map((roleId) => ({ userId: id, roleId })));
    }
  });

  return getUserById(tenantId, id);
}

export async function resetUserPassword(tenantId: string, id: string, input: ResetTenantUserPasswordInput) {
  await getUserById(tenantId, id); // 404s if outside the tenant
  await db
    .update(users)
    .set({ passwordHash: await argon2.hash(input.password), failedLoginAttempts: 0, lockedUntil: null })
    .where(and(eq(users.id, id), eq(users.tenantId, tenantId)));
}

/**
 * Soft delete. A removed user is never hard-deleted — audit history and the
 * `createdBy`/`updatedBy` trail on other records still reference them.
 *
 * Their `user_roles` links are dropped for real, though. A junction row
 * saying "this deleted user holds this role" serves no audit purpose once
 * the user can no longer log in or appear in any list — and leaving it
 * behind would make every role-membership query (member counts, the role
 * deletion guard, the last-admin guard) need to remember to also join users
 * and filter deleted_at, forever, everywhere. Cleaning up the relationship
 * once here is cheaper than that standing obligation.
 */
export async function deleteUser(tenantId: string, id: string, actorId: string) {
  const existing = await getUserById(tenantId, id);
  if (id === actorId) throw new ConflictError('You cannot remove your own account');
  await assertNotLastAdmin(tenantId, id, 'remove');

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ deletedAt: new Date(), isActive: false, updatedBy: actorId, updatedAt: new Date() })
      .where(and(eq(users.id, id), eq(users.tenantId, tenantId)));
    await tx.delete(userRoles).where(eq(userRoles.userId, id));
  });

  return existing;
}
