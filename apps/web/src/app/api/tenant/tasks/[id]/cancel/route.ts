import { cancelTaskSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelTask } from '@/server/services/task.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.TASK_COMPLETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = cancelTaskSchema.parse(await req.json());

  const { before, after } = await cancelTask(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'TASK_CANCEL', entity: 'TASK', entityId: id, oldValue: { status: before.status }, newValue: { status: after.status, reason: body.cancelledReason } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
