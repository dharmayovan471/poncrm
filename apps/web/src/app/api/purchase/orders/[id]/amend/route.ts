import { amendPurchaseOrderSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { amendPurchaseOrder, listAmendments } from '@/server/services/po-amendment.service';
import { getPurchaseOrderById } from '@/server/services/purchase-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** The amendment history for an order, oldest first. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PO_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  // Resolves through the tenant-scoped getter first so an order belonging to
  // another tenant 404s rather than returning an empty history.
  await getPurchaseOrderById(tenantId, id);
  return ok(await listAmendments(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Amending re-opens an approved order and sends it back for approval, so it
 * is a right of its own — separate from both editing a draft and approving.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PO_AMEND);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = amendPurchaseOrderSchema.parse(await req.json());

  const { before, after, amendment, changeCount } = await amendPurchaseOrder(
    tenantId,
    id,
    body,
    RequestContext.current().userId,
  );
  await audit({
    action: 'PURCHASE_ORDER_AMEND',
    entity: 'PURCHASE_ORDER',
    entityId: id,
    oldValue: before,
    newValue: { ...after, amendmentNumber: amendment.amendmentNumber, changeCount },
  });

  return ok({ ...(await getPurchaseOrderById(tenantId, id)), amendment, changeCount });
}, { actorTypes: ['TENANT_USER'] });
