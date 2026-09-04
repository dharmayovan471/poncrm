import { PERMISSIONS, recordCountSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getStockCountById, recordCount } from '@/server/services/stock-count.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Records counted quantities against the frozen sheet. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_COUNT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = recordCountSchema.parse(await req.json());

  const { before, after } = await recordCount(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'STOCK_COUNT_RECORD', entity: 'STOCK_COUNT', entityId: id, oldValue: before, newValue: after });

  return ok(await getStockCountById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
