import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getPurchaseOrderById, submitPurchaseOrder } from '@/server/services/purchase-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PO_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await submitPurchaseOrder(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PO_SUBMIT', entity: 'PURCHASE_ORDER', entityId: id, oldValue: before, newValue: after });

  return ok(await getPurchaseOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
