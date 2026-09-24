import { PERMISSIONS, updateShiftSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteShift, getShiftById, updateShift } from '@/server/services/shift.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SHIFT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getShiftById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SHIFT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateShiftSchema.parse(await req.json());

  const before = await getShiftById(tenantId, id);
  const shift = await updateShift(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SHIFT_UPDATE', entity: 'SHIFT', entityId: id, oldValue: before, newValue: shift });

  return ok(shift);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SHIFT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const before = await getShiftById(tenantId, id);
  const result = await deleteShift(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'SHIFT_RETIRE', entity: 'SHIFT', entityId: id, oldValue: before });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
