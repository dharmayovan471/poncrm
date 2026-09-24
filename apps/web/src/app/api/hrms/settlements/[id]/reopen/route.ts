import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { reopenSettlement } from '@/server/services/exit.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Puts an approved settlement back into draft so it can be recomputed. Impossible once paid. */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FNF_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const settlement = await reopenSettlement(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'FNF_REOPEN',
    entity: 'FULL_AND_FINAL',
    entityId: id,
    newValue: { documentNumber: settlement.documentNumber },
  });

  return ok(settlement);
}, { actorTypes: ['TENANT_USER'] });
