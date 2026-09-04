import { jwtVerify, SignJWT } from 'jose';
import type { AccessTokenPayload } from '@pon/shared';

function getSecret(): Uint8Array {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) {
    throw new Error('JWT_ACCESS_SECRET env var is required');
  }
  return new TextEncoder().encode(secret);
}

function getAccessTtl(): string {
  return process.env.JWT_ACCESS_TTL ?? '15m';
}

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(getAccessTtl())
    .sign(getSecret());
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, getSecret());
  if (
    typeof payload.sub !== 'string' ||
    (payload.actorType !== 'SUPER_ADMIN' && payload.actorType !== 'TENANT_USER') ||
    !Array.isArray(payload.permissions)
  ) {
    throw new Error('Malformed access token payload');
  }
  return {
    sub: payload.sub,
    actorType: payload.actorType,
    tenantId: (payload.tenantId as string | null) ?? null,
    permissions: payload.permissions as string[],
  };
}
