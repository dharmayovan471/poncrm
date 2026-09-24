import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSelfShift } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/** Today's roster row, so "what time am I in" has an answer. Null before a roster is generated. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getSelfShift(tenantId));
}, { actorTypes: ['TENANT_USER'] });
