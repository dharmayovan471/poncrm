import { receiveTransferSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getTransferById, receiveTransfer } from '@/server/services/stock-transfer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Only here does destination stock actually rise. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_TRANSFER_RECEIVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = receiveTransferSchema.parse(await req.json());

  const { before, after } = await receiveTransfer(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'STOCK_TRANSFER_RECEIVE', entity: 'STOCK_TRANSFER', entityId: id, oldValue: before, newValue: after });

  return ok(await getTransferById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
