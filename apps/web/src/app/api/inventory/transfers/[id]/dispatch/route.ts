import { dispatchTransferSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { dispatchTransfer, getTransferById } from '@/server/services/stock-transfer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Stock leaves the source and becomes in-transit. The destination is not credited here. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_TRANSFER_DISPATCH);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = dispatchTransferSchema.parse(await req.json());

  const { before, after } = await dispatchTransfer(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'STOCK_TRANSFER_DISPATCH', entity: 'STOCK_TRANSFER', entityId: id, oldValue: before, newValue: after });

  return ok(await getTransferById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
