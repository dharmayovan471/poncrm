import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getDeliveryById } from '@/server/services/delivery.service';
import { ok } from '@/lib/http';

/**
 * Read-only. A posted delivery has already moved stock, so there is
 * deliberately no PATCH or DELETE — a correction is a future Sales Return,
 * which would post its own reversing ledger entries.
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.DELIVERY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getDeliveryById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
