import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import type { ActorType } from '@pon/shared';
import { verifyAccessToken } from '../auth/jwt';
import { ACCESS_TOKEN_COOKIE } from '../auth/cookies';
import { RequestContext } from '../context/request-context';
import { resolveTenantUserPermissions, resolveWarehouseScope } from '../services/auth.service';
import { UnauthorizedError, ForbiddenError, withErrorHandling } from '@/lib/http';

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]!.trim();
  return req.headers.get('x-real-ip') ?? '0.0.0.0';
}

function readAccessToken(req: NextRequest): string | null {
  const cookieToken = req.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  if (cookieToken) return cookieToken;
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) return authHeader.slice('Bearer '.length);
  return null;
}

interface WithAuthOptions {
  actorTypes?: ActorType[];
}

type RouteHandler<P> = (req: NextRequest, ctx: { params: Promise<P> }) => Promise<NextResponse>;

/**
 * Foundational auth wrapper for every authenticated route handler.
 * Verifies the access token, enforces actorType allowlist, and runs the
 * handler inside an AsyncLocalStorage-backed RequestContext so tenantId is
 * ALWAYS resolved from the verified JWT — never from request body/query.
 */
export function withAuth<P = Record<string, string>>(handler: RouteHandler<P>, options?: WithAuthOptions) {
  return withErrorHandling(async (req: NextRequest, ctx: { params: Promise<P> }) => {
    const token = readAccessToken(req);
    if (!token) throw new UnauthorizedError();

    const payload = await verifyAccessToken(token).catch(() => null);
    if (!payload) throw new UnauthorizedError('Invalid or expired session');

    if (options?.actorTypes && !options.actorTypes.includes(payload.actorType)) {
      throw new ForbiddenError();
    }

    // Resolved fresh on every request rather than trusted from the token —
    // see resolveTenantUserPermissions's comment for why (a large permission
    // catalog silently overflows the browser's per-cookie size limit if
    // baked into the JWT).
    const isTenantUser = payload.actorType === 'TENANT_USER';
    const [permissions, warehouseScope] = await Promise.all([
      isTenantUser ? resolveTenantUserPermissions(payload.sub) : Promise.resolve([]),
      isTenantUser ? resolveWarehouseScope(payload.sub) : Promise.resolve({ warehouseAccessMode: 'ALL' as const, warehouseIds: [] }),
    ]);

    const store = {
      actorType: payload.actorType,
      userId: payload.sub,
      tenantId: payload.tenantId,
      permissions,
      warehouseAccessMode: warehouseScope.warehouseAccessMode,
      warehouseIds: warehouseScope.warehouseIds,
      ip: getClientIp(req),
      userAgent: req.headers.get('user-agent') ?? '',
    };

    return RequestContext.run(store, () => handler(req, ctx));
  });
}
