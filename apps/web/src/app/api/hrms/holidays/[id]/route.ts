import { updateHolidaySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteHoliday, getHolidayById, updateHoliday } from '@/server/services/setup-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.HRMS_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getHolidayById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.HRMS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateHolidaySchema.parse(await req.json());

  const { before, after } = await updateHoliday(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'HOLIDAY_UPDATE', entity: 'HOLIDAY', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.HRMS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteHoliday(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'HOLIDAY_DELETE', entity: 'HOLIDAY', entityId: id, oldValue: deleted });

  return ok({ message: `${deleted.name} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
