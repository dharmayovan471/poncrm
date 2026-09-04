import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db, refreshTokens } from '../db';
import type { ActorType } from '@pon/shared';
import { signAccessToken } from './jwt';

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function parseRefreshTtlMs(): number {
  const ttl = process.env.JWT_REFRESH_TTL ?? '30d';
  const match = /^(\d+)([smhd])$/.exec(ttl);
  if (!match) return 30 * 24 * 60 * 60 * 1000;
  const value = Number(match[1]);
  const unitMs = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as 's' | 'm' | 'h' | 'd'];
  return value * unitMs;
}

interface IssueParams {
  actorType: ActorType;
  userId: string;
  ip: string;
  userAgent: string;
  familyId?: string;
}

export async function issueRefreshToken(params: IssueParams): Promise<{ raw: string; familyId: string }> {
  const raw = randomBytes(48).toString('hex');
  const familyId = params.familyId ?? randomUUID();
  const expiresAt = new Date(Date.now() + parseRefreshTtlMs());

  await db.insert(refreshTokens).values({
    userId: params.actorType === 'TENANT_USER' ? params.userId : null,
    platformUserId: params.actorType === 'SUPER_ADMIN' ? params.userId : null,
    tokenHash: hashToken(raw),
    familyId,
    ipAddress: params.ip,
    userAgent: params.userAgent,
    expiresAt,
  });

  return { raw, familyId };
}

export async function revokeRefreshToken(rawToken: string): Promise<void> {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.tokenHash, hashToken(rawToken)));
}

export async function revokeFamily(familyId: string): Promise<void> {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
}

/** Revokes every active session for a user — used after password reset. */
export async function revokeAllSessionsForUser(actorType: ActorType, userId: string): Promise<void> {
  const ownerColumn = actorType === 'SUPER_ADMIN' ? refreshTokens.platformUserId : refreshTokens.userId;
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(ownerColumn, userId), isNull(refreshTokens.revokedAt)));
}

interface RotateResult {
  accessToken: string;
  refreshToken: string;
  actorType: ActorType;
  userId: string;
  tenantId: string | null;
}

/**
 * Rotates a refresh token. If the presented token was already revoked
 * (reuse of a stolen/old token), the entire token family is revoked as a
 * reuse-detection response and rotation is rejected.
 */
export async function rotateRefreshToken(
  rawToken: string,
  ip: string,
  userAgent: string,
  resolveIdentity: (params: {
    actorType: ActorType;
    userId: string;
  }) => Promise<{ tenantId: string | null; permissions: string[] } | null>,
): Promise<RotateResult> {
  const tokenHash = hashToken(rawToken);
  const record = await db.query.refreshTokens.findFirst({ where: eq(refreshTokens.tokenHash, tokenHash) });

  if (!record) {
    throw new Error('Invalid refresh token');
  }
  if (record.revokedAt) {
    await revokeFamily(record.familyId);
    throw new Error('Refresh token reuse detected; session family revoked');
  }
  if (record.expiresAt.getTime() < Date.now()) {
    throw new Error('Refresh token expired');
  }

  const actorType: ActorType = record.platformUserId ? 'SUPER_ADMIN' : 'TENANT_USER';
  const userId = (record.platformUserId ?? record.userId) as string;

  const identity = await resolveIdentity({ actorType, userId });
  if (!identity) {
    throw new Error('Account no longer exists or is inactive');
  }

  const next = await issueRefreshToken({ actorType, userId, ip, userAgent, familyId: record.familyId });

  await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, record.id));

  const accessToken = await signAccessToken({ sub: userId, actorType, tenantId: identity.tenantId, permissions: identity.permissions });

  return { accessToken, refreshToken: next.raw, actorType, userId, tenantId: identity.tenantId };
}
