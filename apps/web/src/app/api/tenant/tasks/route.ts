import type { NextRequest } from 'next/server';
import { createTaskSchema, PERMISSIONS, taskListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createTask, listTasks } from '@/server/services/task.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.TASK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = taskListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listTasks(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.TASK_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createTaskSchema.parse(await req.json());

  const task = await createTask(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'TASK_CREATE', entity: 'TASK', entityId: task.id, newValue: task });

  return ok(task, 201);
}, { actorTypes: ['TENANT_USER'] });
