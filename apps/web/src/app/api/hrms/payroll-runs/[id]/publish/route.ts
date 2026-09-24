import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { publishRun } from '@/server/services/payroll-run.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Publishes an approved run's payslips to Employee Self-Service — distinct
 * from `/pay`, which additionally marks the run as financially settled.
 * Gated on the same right as approval (not PAYROLL_LOCK/pay) since this is
 * still a reversible, pre-settlement visibility decision.
 */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYROLL_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const result = await publishRun(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PAYROLL_RUN_PUBLISHED', entity: 'PAYROLL_RUN', entityId: id, newValue: { publishedCount: result.publishedCount } });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
