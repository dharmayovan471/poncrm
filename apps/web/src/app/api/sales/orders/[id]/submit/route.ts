import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSaleOrderById, submitSaleOrder } from '@/server/services/sale-order.service';
import { audit } from '@/server/services/audit.service';
import { createNotification, notifyPermissionHolders } from '@/server/services/notification.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SO_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await submitSaleOrder(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'SALE_ORDER_SUBMIT', entity: 'SALE_ORDER', entityId: id, oldValue: before, newValue: after });

  if (after.status === 'PENDING_APPROVAL') {
    await notifyPermissionHolders(tenantId, PERMISSIONS.SO_APPROVE, {
      type: 'SO_APPROVAL_REQUIRED',
      title: `Approval required: ${after.orderNumber}`,
      message: `Value ${after.grandTotal} is awaiting your approval.`,
      entity: 'SALE_ORDER',
      entityId: id,
    });
  } else if (after.status === 'CONFIRMED' && after.createdBy) {
    await createNotification({
      tenantId,
      userId: after.createdBy,
      type: 'SO_CONFIRMED',
      title: `Sale order confirmed: ${after.orderNumber}`,
      message: `No approval was required — stock has been reserved.`,
      entity: 'SALE_ORDER',
      entityId: id,
    });
  }

  return ok(await getSaleOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
