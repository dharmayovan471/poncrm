import { createLookupSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  createLookup,
  isLookupType,
  listLookups,
  lookupEntity,
  lookupPermissions,
} from '@/server/services/lookup.service';
import { audit } from '@/server/services/audit.service';
import { NotFoundError, ok } from '@/lib/http';

/**
 * One route pair serves all six lookup masters. `type` is validated against a
 * whitelist before it reaches the service, so an arbitrary path segment can
 * never be used to reach an unintended table.
 */
export const GET = withAuth<{ type: string }>(async (req, ctx) => {
  const { type } = await ctx.params;
  if (!isLookupType(type)) throw new NotFoundError('Lookup type');

  requirePermission(lookupPermissions(type).view);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const isActiveParam = searchParams.get('isActive');
  const result = await listLookups(type, tenantId, {
    search: searchParams.get('search') ?? undefined,
    isActive: isActiveParam === null ? undefined : isActiveParam === 'true',
    page: Number(searchParams.get('page') ?? 1),
    pageSize: Math.min(100, Number(searchParams.get('pageSize') ?? 20)),
  });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ type: string }>(async (req, ctx) => {
  const { type } = await ctx.params;
  if (!isLookupType(type)) throw new NotFoundError('Lookup type');

  requirePermission(lookupPermissions(type).create);
  const tenantId = RequestContext.requireTenantId();
  const body = createLookupSchema.parse(await req.json());

  const row = await createLookup(type, tenantId, body, RequestContext.current().userId);
  await audit({ action: `${lookupEntity(type)}_CREATE`, entity: lookupEntity(type), entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
