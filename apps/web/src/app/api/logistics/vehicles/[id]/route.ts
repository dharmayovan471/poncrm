import { updateVehicleSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteVehicle, getVehicleById, updateVehicle } from '@/server/services/setup-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LOGISTICS_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getVehicleById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LOGISTICS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateVehicleSchema.parse(await req.json());

  const { before, after } = await updateVehicle(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'VEHICLE_UPDATE', entity: 'VEHICLE', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LOGISTICS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteVehicle(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'VEHICLE_DELETE', entity: 'VEHICLE', entityId: id, oldValue: deleted });

  return ok({ message: `${deleted.vehicleNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
