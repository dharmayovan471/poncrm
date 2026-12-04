import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelRun, getRun, listPayslips } from '@/server/services/payroll-run.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { runAccountingHook, syncPayrollRun } from '@/server/services/accounts/auto-posting.service';

/** The run with its payslips — the figures, not the line detail. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYROLL_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const [run, payslips] = await Promise.all([getRun(tenantId, id), listPayslips(tenantId, id)]);
  return ok({ ...run, payslips });
}, { actorTypes: ['TENANT_USER'] });

/**
 * Cancels a run.
 *
 * Refused once the run has been paid: the correction for money already sent is
 * an adjustment in a later period, not a rewrite of this one.
 */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYROLL_PROCESS);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const run = await cancelRun(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PAYROLL_RUN_CANCEL', entity: 'PAYROLL_RUN', entityId: id, newValue: { documentNumber: run.documentNumber } });

  // Accounts posting runs after the payroll action is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncPayrollRun(tenantId, id));

  return ok(run);
}, { actorTypes: ['TENANT_USER'] });
