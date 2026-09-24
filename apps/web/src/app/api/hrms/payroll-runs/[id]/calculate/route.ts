import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { calculateRun } from '@/server/services/payroll-run.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Calculates the run (§36).
 *
 * Safe to repeat while the run is unapproved: payslips are rebuilt from
 * scratch, so a corrected attendance day can *remove* a line rather than
 * leaving a stale one behind. The response carries the validation issues, and
 * any of severity ERROR will block approval until it is dealt with.
 */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYROLL_PROCESS);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const result = await calculateRun(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'PAYROLL_RUN_CALCULATE',
    entity: 'PAYROLL_RUN',
    entityId: id,
    newValue: {
      documentNumber: result.run.documentNumber,
      employeeCount: result.run.employeeCount,
      grossEarnings: result.run.grossEarnings,
      netPayable: result.run.netPayable,
      errors: result.issues.filter((i) => i.severity === 'ERROR').length,
      warnings: result.issues.filter((i) => i.severity === 'WARNING').length,
    },
  });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
