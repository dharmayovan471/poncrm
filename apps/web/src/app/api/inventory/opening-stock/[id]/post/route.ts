import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getOpeningStockById, postOpeningStock } from '@/server/services/opening-stock.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Writes opening balances through the ledger, never straight into the balance. */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPENING_STOCK_POST);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await postOpeningStock(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'OPENING_STOCK_POST', entity: 'OPENING_STOCK', entityId: id, oldValue: before, newValue: after });

  return ok(await getOpeningStockById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
