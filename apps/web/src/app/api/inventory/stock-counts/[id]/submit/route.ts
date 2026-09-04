import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getStockCountById, submitStockCount } from '@/server/services/stock-count.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_COUNT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await submitStockCount(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'STOCK_COUNT_SUBMIT', entity: 'STOCK_COUNT', entityId: id, oldValue: before, newValue: after });

  return ok(await getStockCountById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
