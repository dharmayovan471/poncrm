import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { completeTask } from '@/server/services/task.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TASK_COMPLETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await completeTask(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'TASK_COMPLETE', entity: 'TASK', entityId: id, oldValue: { status: before.status }, newValue: { status: after.status } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
