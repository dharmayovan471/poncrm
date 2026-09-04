import { approvePurchaseOrderSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decidePurchaseOrder, getPurchaseOrderById } from '@/server/services/purchase-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  // The authorisation gate for approval. A user without PO_APPROVE is
  // rejected here before any state is touched.
  requirePermission(PERMISSIONS.PO_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = approvePurchaseOrderSchema.parse(await req.json());

  const { before, after } = await decidePurchaseOrder(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: body.decision === 'APPROVED' ? 'PO_APPROVE' : 'PO_REJECT',
    entity: 'PURCHASE_ORDER',
    entityId: id,
    oldValue: before,
    newValue: after,
  });

  return ok(await getPurchaseOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
