import { randomBytes, createHash } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import {
  db,
  passwordResetTokens,
  permissions as permissionsTable,
  platformUsers,
  rolePermissions,
  roles,
  tenants,
  userRoles,
  users,
  warehouseUserScope,
} from '../db';
import type { ActorType } from '@pon/shared';
import { hashPassword, verifyPassword } from '../auth/password';
import { signAccessToken } from '../auth/jwt';
import { issueRefreshToken, revokeAllSessionsForUser, revokeRefreshToken, rotateRefreshToken } from '../auth/tokens';
import { checkLockout, recordLoginActivity, registerFailedAttempt, resetFailedAttempts } from '../auth/lockout';
import { mailer } from './mailer';
import { HttpError, UnauthorizedError } from '@/lib/http';

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function passwordResetTtlMs(): number {
  return Number(process.env.PASSWORD_RESET_TOKEN_TTL_MINUTES ?? 30) * 60_000;
}

/**
 * Resolved fresh on every authenticated request by with-auth.ts — NOT
 * embedded in the JWT. A tenant admin's full permission set (~180 codes and
 * growing with every new module) pushed the access-token cookie past
 * browsers' ~4096-byte per-cookie limit, which gets the cookie silently
 * dropped rather than rejected with an error: login would appear to
 * succeed, then immediately bounce back to the login screen on the very
 * next request. The JWT now carries only small, fixed-size identity claims
 * (sub/actorType/tenantId); this function is the live source of truth.
 */
export async function resolveTenantUserPermissions(userId: string): Promise<string[]> {
  const rows = await db
    .select({ code: permissionsTable.code })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissions.permissionId))
    .where(eq(userRoles.userId, userId));
  return [...new Set(rows.map((r) => r.code))];
}

/** Same "resolved live, not embedded in the JWT" reasoning as resolveTenantUserPermissions — a SPECIFIC-scoped user with many warehouses would hit the same cookie-size cliff otherwise. */
export async function resolveWarehouseScope(
  userId: string,
): Promise<{ warehouseAccessMode: 'ALL' | 'SPECIFIC'; warehouseIds: string[] }> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user || user.warehouseAccessMode !== 'SPECIFIC') return { warehouseAccessMode: 'ALL', warehouseIds: [] };

  const rows = await db
    .select({ warehouseId: warehouseUserScope.warehouseId })
    .from(warehouseUserScope)
    .where(eq(warehouseUserScope.userId, userId));
  return { warehouseAccessMode: 'SPECIFIC', warehouseIds: rows.map((r) => r.warehouseId) };
}

interface AuthResult {
  accessToken: string;
  refreshToken: string;
}

export async function superAdminLogin(
  email: string,
  password: string,
  ip: string,
  userAgent: string,
): Promise<AuthResult & { admin: { id: string; email: string; fullName: string } }> {
  const admin = await db.query.platformUsers.findFirst({ where: eq(platformUsers.email, email) });

  if (!admin) {
    await recordLoginActivity({ actorType: 'SUPER_ADMIN', emailAttempted: email, success: false, failureReason: 'NOT_FOUND', ip, userAgent });
    throw new UnauthorizedError('Invalid email or password');
  }

  const lockout = await checkLockout('SUPER_ADMIN', admin.id);
  if (lockout.locked) {
    await recordLoginActivity({ actorType: 'SUPER_ADMIN', userId: admin.id, emailAttempted: email, success: false, failureReason: 'LOCKED', ip, userAgent });
    throw new HttpError(423, 'Account temporarily locked due to too many failed attempts. Try again later.', 'LOCKED');
  }

  if (!admin.isActive || !(await verifyPassword(password, admin.passwordHash))) {
    await registerFailedAttempt('SUPER_ADMIN', admin.id);
    await recordLoginActivity({ actorType: 'SUPER_ADMIN', userId: admin.id, emailAttempted: email, success: false, failureReason: 'BAD_CREDENTIALS', ip, userAgent });
    throw new UnauthorizedError('Invalid email or password');
  }

  await resetFailedAttempts('SUPER_ADMIN', admin.id);
  await recordLoginActivity({ actorType: 'SUPER_ADMIN', userId: admin.id, emailAttempted: email, success: true, ip, userAgent });

  const accessToken = await signAccessToken({ sub: admin.id, actorType: 'SUPER_ADMIN', tenantId: null, permissions: [] });
  const { raw: refreshToken } = await issueRefreshToken({ actorType: 'SUPER_ADMIN', userId: admin.id, ip, userAgent });

  return { accessToken, refreshToken, admin: { id: admin.id, email: admin.email, fullName: admin.fullName } };
}

export async function tenantLogin(
  tenantCode: string,
  email: string,
  password: string,
  ip: string,
  userAgent: string,
): Promise<AuthResult & { user: { id: string; email: string; firstName: string; lastName: string }; tenant: { id: string; companyName: string } }> {
  const tenant = await db.query.tenants.findFirst({ where: eq(tenants.tenantCode, tenantCode) });
  if (!tenant || tenant.status !== 'ACTIVE') {
    await recordLoginActivity({ actorType: 'TENANT_USER', emailAttempted: email, success: false, failureReason: 'TENANT_NOT_FOUND', ip, userAgent });
    throw new UnauthorizedError('Invalid tenant, email, or password');
  }

  const user = await db.query.users.findFirst({ where: and(eq(users.tenantId, tenant.id), eq(users.email, email)) });
  if (!user) {
    await recordLoginActivity({ actorType: 'TENANT_USER', tenantId: tenant.id, emailAttempted: email, success: false, failureReason: 'NOT_FOUND', ip, userAgent });
    throw new UnauthorizedError('Invalid tenant, email, or password');
  }

  const lockout = await checkLockout('TENANT_USER', user.id);
  if (lockout.locked) {
    await recordLoginActivity({ actorType: 'TENANT_USER', userId: user.id, tenantId: tenant.id, emailAttempted: email, success: false, failureReason: 'LOCKED', ip, userAgent });
    throw new HttpError(423, 'Account temporarily locked due to too many failed attempts. Try again later.', 'LOCKED');
  }

  if (!user.isActive || !(await verifyPassword(password, user.passwordHash))) {
    await registerFailedAttempt('TENANT_USER', user.id);
    await recordLoginActivity({ actorType: 'TENANT_USER', userId: user.id, tenantId: tenant.id, emailAttempted: email, success: false, failureReason: 'BAD_CREDENTIALS', ip, userAgent });
    throw new UnauthorizedError('Invalid tenant, email, or password');
  }

  await resetFailedAttempts('TENANT_USER', user.id);
  await recordLoginActivity({ actorType: 'TENANT_USER', userId: user.id, tenantId: tenant.id, emailAttempted: email, success: true, ip, userAgent });

  // Permissions/warehouse scope are resolved live per-request by with-auth.ts,
  // not embedded here — see resolveTenantUserPermissions's comment.
  const accessToken = await signAccessToken({ sub: user.id, actorType: 'TENANT_USER', tenantId: tenant.id, permissions: [] });
  const { raw: refreshToken } = await issueRefreshToken({ actorType: 'TENANT_USER', userId: user.id, ip, userAgent });

  return {
    accessToken,
    refreshToken,
    user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName },
    tenant: { id: tenant.id, companyName: tenant.companyName },
  };
}

export async function refreshSession(rawRefreshToken: string, ip: string, userAgent: string): Promise<AuthResult> {
  const result = await rotateRefreshToken(rawRefreshToken, ip, userAgent, async ({ actorType, userId }) => {
    if (actorType === 'SUPER_ADMIN') {
      const admin = await db.query.platformUsers.findFirst({ where: eq(platformUsers.id, userId) });
      if (!admin?.isActive) return null;
      return { tenantId: null, permissions: [] };
    }
    const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!user?.isActive) return null;
    return { tenantId: user.tenantId, permissions: [] };
  });

  return { accessToken: result.accessToken, refreshToken: result.refreshToken };
}

export async function logout(rawRefreshToken: string | null): Promise<void> {
  if (rawRefreshToken) {
    await revokeRefreshToken(rawRefreshToken);
  }
}

/** Never reveals whether an email exists — always resolves the same way regardless. */
export async function requestPasswordReset(email: string): Promise<void> {
  const admin = await db.query.platformUsers.findFirst({ where: eq(platformUsers.email, email) });
  const tenantUser = !admin ? await db.query.users.findFirst({ where: eq(users.email, email) }) : null;

  if (!admin && !tenantUser) return;

  const raw = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + passwordResetTtlMs());

  await db.insert(passwordResetTokens).values({
    platformUserId: admin?.id,
    userId: tenantUser?.id,
    tokenHash: hashToken(raw),
    expiresAt,
  });

  const appBaseUrl = process.env.APP_BASE_URL ?? 'http://localhost:3000';
  await mailer.send({
    to: email,
    subject: 'Reset your password',
    text: `Reset your password: ${appBaseUrl}/reset-password?token=${raw}`,
  });
}

export async function resetPassword(rawToken: string, newPassword: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  const record = await db.query.passwordResetTokens.findFirst({
    where: and(eq(passwordResetTokens.tokenHash, tokenHash), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())),
  });

  if (!record) {
    throw new HttpError(400, 'This reset link is invalid or has expired', 'INVALID_TOKEN');
  }

  const actorType: ActorType = record.platformUserId ? 'SUPER_ADMIN' : 'TENANT_USER';
  const userId = (record.platformUserId ?? record.userId) as string;
  const passwordHash = await hashPassword(newPassword);

  if (actorType === 'SUPER_ADMIN') {
    await db.update(platformUsers).set({ passwordHash }).where(eq(platformUsers.id, userId));
  } else {
    await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
  }

  await db.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, record.id));
  await resetFailedAttempts(actorType, userId);
  await revokeAllSessionsForUser(actorType, userId);
}
