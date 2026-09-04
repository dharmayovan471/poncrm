import { decideAdjustmentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideAdjustment, getAdjustmentById } from '@/server/services/stock-adjustment.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * An adjustment is the one way to create or destroy stock without a supplier
 * document, so approval is a separate right from raising one.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_ADJUST_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideAdjustmentSchema.parse(await req.json());

  const { before, after } = await decideAdjustment(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: body.decision === 'APPROVED' ? 'STOCK_ADJUSTMENT_APPROVE' : 'STOCK_ADJUSTMENT_REJECT',
    entity: 'STOCK_ADJUSTMENT',
    entityId: id,
    oldValue: before,
    newValue: after,
  });

  return ok(await getAdjustmentById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
