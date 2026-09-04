import { PERMISSIONS, updateRackSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteRack, getRackById, updateRack } from '@/server/services/warehouse-location.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LOCATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getRackById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateRackSchema.parse(await req.json());

  const { before, after } = await updateRack(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'RACK_UPDATE', entity: 'RACK', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteRack(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'RACK_DELETE', entity: 'RACK', entityId: id, oldValue: removed });

  return ok({ message: `Rack ${removed.code} deleted` });
}, { actorTypes: ['TENANT_USER'] });
