import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listSelfPayslips } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/**
 * The employee's own payslips, newest first.
 *
 * Only published ones: an unpublished payslip belongs to a run somebody is
 * still working on, and a figure that is going to change is worse than no
 * figure.
 */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  return ok(await listSelfPayslips(tenantId));
}, { actorTypes: ['TENANT_USER'] });
