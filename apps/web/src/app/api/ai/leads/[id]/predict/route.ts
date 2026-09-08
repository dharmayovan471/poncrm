import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { assertEntityInTenant, predictLead } from '@/server/services/ai/prediction.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Forces a recompute, ignoring the cache — the "Re-score" action on the lead screen. */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.AI_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  await assertEntityInTenant(tenantId, 'LEAD', id);

  const result = await predictLead(tenantId, id, true);
  await audit({ action: 'AI_PREDICT_LEAD', entity: 'AI_PREDICTION', entityId: id, newValue: result });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
