import { eq } from 'drizzle-orm';
import { db, loginActivity, platformUsers, users } from '../db';
import type { ActorType } from '@pon/shared';

function getMaxAttempts(): number {
  return Number(process.env.MAX_LOGIN_ATTEMPTS ?? 5);
}

function getLockoutDurationMs(): number {
  return Number(process.env.LOCKOUT_DURATION_MINUTES ?? 15) * 60_000;
}

export async function checkLockout(
  actorType: ActorType,
  userId: string,
): Promise<{ locked: boolean; retryAfter?: Date }> {
  const record =
    actorType === 'SUPER_ADMIN'
      ? await db.query.platformUsers.findFirst({ where: eq(platformUsers.id, userId) })
      : await db.query.users.findFirst({ where: eq(users.id, userId) });

  if (!record?.lockedUntil) return { locked: false };
  if (record.lockedUntil.getTime() > Date.now()) {
    return { locked: true, retryAfter: record.lockedUntil };
  }
  return { locked: false };
}

export async function registerFailedAttempt(actorType: ActorType, userId: string): Promise<void> {
  const maxAttempts = getMaxAttempts();

  if (actorType === 'SUPER_ADMIN') {
    const record = await db.query.platformUsers.findFirst({ where: eq(platformUsers.id, userId) });
    if (!record) return;
    const attempts = record.failedLoginAttempts + 1;
    const lockedUntil = attempts >= maxAttempts ? new Date(Date.now() + getLockoutDurationMs()) : record.lockedUntil;
    await db.update(platformUsers).set({ failedLoginAttempts: attempts, lockedUntil }).where(eq(platformUsers.id, userId));
    return;
  }

  const record = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!record) return;
  const attempts = record.failedLoginAttempts + 1;
  const lockedUntil = attempts >= maxAttempts ? new Date(Date.now() + getLockoutDurationMs()) : record.lockedUntil;
  await db.update(users).set({ failedLoginAttempts: attempts, lockedUntil }).where(eq(users.id, userId));
}

export async function resetFailedAttempts(actorType: ActorType, userId: string): Promise<void> {
  if (actorType === 'SUPER_ADMIN') {
    await db
      .update(platformUsers)
      .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(eq(platformUsers.id, userId));
    return;
  }
  await db
    .update(users)
    .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(users.id, userId));
}

export async function recordLoginActivity(params: {
  actorType: ActorType;
  userId?: string;
  tenantId?: string | null;
  emailAttempted: string;
  success: boolean;
  failureReason?: string;
  ip: string;
  userAgent: string;
}): Promise<void> {
  await db.insert(loginActivity).values({
    userId: params.actorType === 'TENANT_USER' ? params.userId : undefined,
    platformUserId: params.actorType === 'SUPER_ADMIN' ? params.userId : undefined,
    tenantId: params.tenantId ?? undefined,
    emailAttempted: params.emailAttempted,
    success: params.success,
    failureReason: params.failureReason,
    ipAddress: params.ip,
    userAgent: params.userAgent,
  });
}
