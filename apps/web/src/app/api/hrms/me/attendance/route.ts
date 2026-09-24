import type { NextRequest } from 'next/server';
import { PERMISSIONS, selfPeriodQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSelfAttendance } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/** The employee's own month, day by day, with the shift as it stood on each day. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await getSelfAttendance(tenantId, selfPeriodQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });
