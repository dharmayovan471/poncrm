import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { compareQuotations } from '@/server/services/quotation.service';
import { ok } from '@/lib/http';

/** Side-by-side quotation comparison for one RFQ (spec §8). */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.QUOTATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await compareQuotations(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });