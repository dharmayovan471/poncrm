import { PERMISSIONS, updateTaskSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteTask, getTaskById, updateTask } from '@/server/services/task.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TASK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getTaskById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.TASK_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateTaskSchema.parse(await req.json());

  const { before, after } = await updateTask(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'TASK_UPDATE', entity: 'TASK', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TASK_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteTask(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'TASK_DELETE', entity: 'TASK', entityId: id, oldValue: removed });

  return ok({ message: `${removed.title} deleted` });
}, { actorTypes: ['TENANT_USER'] });
