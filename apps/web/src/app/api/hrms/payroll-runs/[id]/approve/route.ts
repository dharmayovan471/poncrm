import { approvePayrollRunSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { approveRun, reopenRun } from '@/server/services/payroll-run.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { runAccountingHook, syncPayrollRun } from '@/server/services/accounts/auto-posting.service';

/**
 * Approves a calculated run and allocates the payslip numbers (§37).
 *
 * Refused while validation reports an error. A warning is a judgement the
 * approver makes; an error means a figure is known to be wrong.
 *
 * Gated on PAYROLL_APPROVE rather than PAYROLL_PROCESS, so whoever runs payroll
 * cannot also sign it off.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PAYROLL_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = approvePayrollRunSchema.parse(await req.json().catch(() => ({})));

  const run = await approveRun(tenantId, id, body.remarks ?? null, RequestContext.current().userId);
  await audit({
    action: 'PAYROLL_RUN_APPROVE',
    entity: 'PAYROLL_RUN',
    entityId: id,
    newValue: {
      documentNumber: run.documentNumber,
      employeeCount: run.employeeCount,
      netPayable: run.netPayable,
      remarks: body.remarks,
    },
  });

  // Accounts posting runs after the payroll action is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncPayrollRun(tenantId, id));

  return ok(run);
}, { actorTypes: ['TENANT_USER'] });

/**
 * Reopens an approved run so it can be recalculated.
 *
 * Recorded, and impossible once the run is paid.
 */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYROLL_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const run = await reopenRun(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PAYROLL_RUN_REOPEN', entity: 'PAYROLL_RUN', entityId: id, newValue: { documentNumber: run.documentNumber } });

  // Accounts posting runs after the payroll action is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncPayrollRun(tenantId, id));

  return ok(run);
}, { actorTypes: ['TENANT_USER'] });
