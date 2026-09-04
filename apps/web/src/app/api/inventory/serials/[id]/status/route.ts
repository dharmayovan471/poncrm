import { updateSerialStatusSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { updateSerialStatus } from '@/server/services/batch-serial.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Manual status change on one unit, e.g. writing off a damaged item. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SERIAL_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateSerialStatusSchema.parse(await req.json());

  const { before, after } = await updateSerialStatus(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SERIAL_STATUS_CHANGE', entity: 'SERIAL_NUMBER', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
