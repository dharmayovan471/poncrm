import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getGrnForInvoicing } from '@/server/services/purchase-invoice.service';
import { ok } from '@/lib/http';

/** Pre-fill data for raising an invoice against a posted goods receipt. */
export const GET = withAuth<{ grnId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.INVOICE_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { grnId } = await ctx.params;
  return ok(await getGrnForInvoicing(tenantId, grnId));
}, { actorTypes: ['TENANT_USER'] });