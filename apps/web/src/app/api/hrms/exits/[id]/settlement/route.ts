import { computeFnfSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { computeSettlement } from '@/server/services/exit.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Computes the full and final settlement (§44).
 *
 * Rebuilt from scratch every time rather than patched, for the same reason a
 * payroll run is: recomputing after a clearance decision has to be able to
 * remove a line, and a patch cannot. Only a draft can be recomputed.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.FNF_PROCESS);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = computeFnfSchema.parse(await req.json());

  const settlement = await computeSettlement(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'FNF_COMPUTE',
    entity: 'FULL_AND_FINAL',
    entityId: settlement.id,
    newValue: {
      documentNumber: settlement.documentNumber,
      exitId: id,
      totalEarnings: settlement.totalEarnings,
      totalDeductions: settlement.totalDeductions,
      netPayable: settlement.netPayable,
      lines: settlement.items.length,
    },
  });

  return ok(settlement);
}, { actorTypes: ['TENANT_USER'] });
