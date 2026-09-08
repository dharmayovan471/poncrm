import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { assertEntityInTenant, predictOpportunity } from '@/server/services/ai/prediction.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.AI_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  await assertEntityInTenant(tenantId, 'OPPORTUNITY', id);

  const result = await predictOpportunity(tenantId, id, true);
  await audit({ action: 'AI_PREDICT_OPPORTUNITY', entity: 'AI_PREDICTION', entityId: id, newValue: result });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
