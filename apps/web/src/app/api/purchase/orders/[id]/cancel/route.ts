import { cancelPurchaseOrderSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelPurchaseOrder, getPurchaseOrderById } from '@/server/services/purchase-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PO_CANCEL);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = cancelPurchaseOrderSchema.parse(await req.json());

  const { before, after } = await cancelPurchaseOrder(tenantId, id, body.reason, RequestContext.current().userId);
  await audit({ action: 'PO_CANCEL', entity: 'PURCHASE_ORDER', entityId: id, oldValue: before, newValue: after });

  return ok(await getPurchaseOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
