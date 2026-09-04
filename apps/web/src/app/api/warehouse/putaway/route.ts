import type { NextRequest } from 'next/server';
import { PERMISSIONS, putawayTaskListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listPutawayTasks } from '@/server/services/warehouse-ops.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PUTAWAY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = putawayTaskListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listPutawayTasks(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
