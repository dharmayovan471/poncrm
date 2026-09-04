import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getAdjustmentById, postAdjustment } from '@/server/services/stock-adjustment.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Writes the adjustment to stock. Separate right again — approving is not posting. */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_ADJUST_POST);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await postAdjustment(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'STOCK_ADJUSTMENT_POST', entity: 'STOCK_ADJUSTMENT', entityId: id, oldValue: before, newValue: after });

  return ok(await getAdjustmentById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
