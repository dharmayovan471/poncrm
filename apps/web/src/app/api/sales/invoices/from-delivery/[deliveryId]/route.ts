import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getDeliveryForInvoicing } from '@/server/services/sales-invoice.service';
import { ok } from '@/lib/http';

/** Pre-fill data for raising an invoice against a posted delivery. */
export const GET = withAuth<{ deliveryId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SI_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { deliveryId } = await ctx.params;
  return ok(await getDeliveryForInvoicing(tenantId, deliveryId));
}, { actorTypes: ['TENANT_USER'] });
