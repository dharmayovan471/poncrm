import type { NextRequest } from 'next/server';
import { PERMISSIONS, pickTaskListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listPickTasks } from '@/server/services/warehouse-ops.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PICK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = pickTaskListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listPickTasks(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
