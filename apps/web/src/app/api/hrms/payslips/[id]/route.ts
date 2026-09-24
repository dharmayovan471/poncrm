import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getPayslip } from '@/server/services/payroll-run.service';
import { ok } from '@/lib/http';

/**
 * One payslip with every line, including how each figure was arrived at.
 *
 * Gated on PAYSLIP_VIEW: seeing that a payroll run exists is not the same as
 * seeing what an individual was paid (§58).
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYSLIP_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getPayslip(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
