import type { NextRequest } from 'next/server';
import { PERMISSIONS, selfLeaveQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSelfRequests } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/** On-duty, permission and overtime — one list to the person who raised them. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const { year } = selfLeaveQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await getSelfRequests(tenantId, year ?? new Date().getUTCFullYear()));
}, { actorTypes: ['TENANT_USER'] });
