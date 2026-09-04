import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { approveTransfer, getTransferById } from '@/server/services/stock-transfer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_TRANSFER_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await approveTransfer(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'STOCK_TRANSFER_APPROVE', entity: 'STOCK_TRANSFER', entityId: id, oldValue: before, newValue: after });

  return ok(await getTransferById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
