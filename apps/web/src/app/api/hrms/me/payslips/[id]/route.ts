import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSelfPayslip } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/**
 * One of the employee's own payslips, line by line.
 *
 * This is the one place in the namespace that takes an id, so the ownership
 * check is explicit: a payslip belonging to somebody else reads as missing,
 * not as forbidden, because "forbidden" would confirm it exists.
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getSelfPayslip(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
