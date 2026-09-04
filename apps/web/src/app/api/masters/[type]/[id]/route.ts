import { updateLookupSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  deleteLookup,
  getLookupById,
  isLookupType,
  lookupEntity,
  lookupPermissions,
  updateLookup,
} from '@/server/services/lookup.service';
import { audit } from '@/server/services/audit.service';
import { NotFoundError, ok } from '@/lib/http';

export const GET = withAuth<{ type: string; id: string }>(async (_req, ctx) => {
  const { type, id } = await ctx.params;
  if (!isLookupType(type)) throw new NotFoundError('Master type');

  requirePermission(lookupPermissions(type).view);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getLookupById(type, tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ type: string; id: string }>(async (req, ctx) => {
  const { type, id } = await ctx.params;
  if (!isLookupType(type)) throw new NotFoundError('Master type');

  requirePermission(lookupPermissions(type).edit);
  const tenantId = RequestContext.requireTenantId();
  const body = updateLookupSchema.parse(await req.json());

  const { before, after } = await updateLookup(type, tenantId, id, body, RequestContext.current().userId);
  await audit({ action: `${lookupEntity(type)}_UPDATE`, entity: lookupEntity(type), entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ type: string; id: string }>(async (_req, ctx) => {
  const { type, id } = await ctx.params;
  if (!isLookupType(type)) throw new NotFoundError('Master type');

  requirePermission(lookupPermissions(type).remove);
  const tenantId = RequestContext.requireTenantId();

  const deleted = await deleteLookup(type, tenantId, id, RequestContext.current().userId);
  await audit({ action: `${lookupEntity(type)}_DELETE`, entity: lookupEntity(type), entityId: id, oldValue: deleted });

  return ok({ message: `${deleted.name} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
