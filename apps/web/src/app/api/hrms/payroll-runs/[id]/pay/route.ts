import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { markRunPaid } from '@/server/services/payroll-run.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { runAccountingHook, syncPayrollRun } from '@/server/services/accounts/auto-posting.service';

/**
 * Marks an approved run as paid and publishes its payslips (§37).
 *
 * The end of the line: a paid run can no longer be reopened, recalculated or
 * cancelled. Money has left, and the correction for that belongs in a later
 * period.
 *
 * Gated on PAYROLL_LOCK — the same right that closes an attendance period.
 */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYROLL_LOCK);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const run = await markRunPaid(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'PAYROLL_RUN_PAID',
    entity: 'PAYROLL_RUN',
    entityId: id,
    newValue: { documentNumber: run.documentNumber, netPayable: run.netPayable, employeeCount: run.employeeCount },
  });

  // Accounts posting runs after the payroll action is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncPayrollRun(tenantId, id));

  return ok(run);
}, { actorTypes: ['TENANT_USER'] });
