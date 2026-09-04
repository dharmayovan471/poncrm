import { decideStockCountSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideStockCount, getStockCountById } from '@/server/services/stock-count.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Approving a count is what turns a variance into an adjustment, so it is a
 * right of its own — the person who counted the shelf should not be the one
 * who authorises writing the shortage off.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_COUNT_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideStockCountSchema.parse(await req.json());

  const { before, after, adjustmentIds } = await decideStockCount(
    tenantId,
    id,
    body,
    RequestContext.current().userId,
  );
  await audit({
    action: body.decision === 'APPROVED' ? 'STOCK_COUNT_APPROVE' : 'STOCK_COUNT_REJECT',
    entity: 'STOCK_COUNT',
    entityId: id,
    oldValue: before,
    newValue: { ...after, adjustmentIds },
  });

  return ok({ ...(await getStockCountById(tenantId, id)), adjustmentIds });
}, { actorTypes: ['TENANT_USER'] });
