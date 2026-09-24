import { approveFnfSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { approveSettlement } from '@/server/services/exit.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Approves the settlement (§44).
 *
 * Gated on FNF_APPROVE rather than FNF_PROCESS, so whoever prepares a
 * settlement cannot also sign it off. Refused while clearance is incomplete.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.FNF_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = approveFnfSchema.parse(await req.json());

  const settlement = await approveSettlement(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'FNF_APPROVE',
    entity: 'FULL_AND_FINAL',
    entityId: id,
    newValue: { documentNumber: settlement.documentNumber, netPayable: settlement.netPayable, remarks: body.remarks },
  });

  return ok(settlement);
}, { actorTypes: ['TENANT_USER'] });
