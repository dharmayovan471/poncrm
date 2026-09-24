import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSelfProfile } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/**
 * The employee behind the current login (spec §45).
 *
 * Every route under `/api/hrms/me` takes no employee id. The employee is
 * resolved from the session, so a request cannot ask about somebody else even
 * by tampering — which is the only way to honour "an employee must never access
 * another employee's salary, payslip, bank details or documents" without
 * relying on a check being remembered on every route.
 */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getSelfProfile(tenantId));
}, { actorTypes: ['TENANT_USER'] });
