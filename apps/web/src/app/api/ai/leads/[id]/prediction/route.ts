import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { assertEntityInTenant, predictLead } from '@/server/services/ai/prediction.service';
import { ok } from '@/lib/http';

/** Returns the cached prediction, recomputing only if it is missing or stale. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.AI_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  await assertEntityInTenant(tenantId, 'LEAD', id);
  return ok(await predictLead(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
