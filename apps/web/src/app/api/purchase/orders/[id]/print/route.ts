import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getPurchaseOrderPrintData } from '@/server/services/purchase-order.service';
import { ok } from '@/lib/http';

/** Letterhead, supplier, ship-to and line details for the printed Purchase Order. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PO_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getPurchaseOrderPrintData(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
