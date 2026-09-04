import { approveSaleOrderSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideSaleOrder, getSaleOrderById } from '@/server/services/sale-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SO_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = approveSaleOrderSchema.parse(await req.json());

  const { before, after } = await decideSaleOrder(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: body.decision === 'APPROVED' ? 'SALE_ORDER_APPROVE' : 'SALE_ORDER_REJECT',
    entity: 'SALE_ORDER',
    entityId: id,
    oldValue: before,
    newValue: after,
  });

  return ok(await getSaleOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
