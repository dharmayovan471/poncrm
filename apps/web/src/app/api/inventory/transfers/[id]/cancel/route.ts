import { cancelPurchaseOrderSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelTransfer, getTransferById } from '@/server/services/stock-transfer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Reuses the shared "cancel with a reason" body shape. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_TRANSFER);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = cancelPurchaseOrderSchema.parse(await req.json());

  const { before, after } = await cancelTransfer(tenantId, id, body.reason, RequestContext.current().userId);
  await audit({ action: 'STOCK_TRANSFER_CANCEL', entity: 'STOCK_TRANSFER', entityId: id, oldValue: before, newValue: after });

  return ok(await getTransferById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
