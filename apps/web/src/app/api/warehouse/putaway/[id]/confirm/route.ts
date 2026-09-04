import { confirmPutawaySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { confirmPutawayTask } from '@/server/services/warehouse-ops.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PUTAWAY_EXECUTE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = confirmPutawaySchema.parse(await req.json());

  const { before, after } = await confirmPutawayTask(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PUTAWAY_CONFIRM', entity: 'PUTAWAY_TASK', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
