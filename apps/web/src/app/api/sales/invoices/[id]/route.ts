import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getInvoiceById } from '@/server/services/sales-invoice.service';
import { ok } from '@/lib/http';

/**
 * Read-only. An issued invoice is immutable — same as Delivery/GRN — so
 * there is deliberately no PATCH; a correction is a future Sales Credit
 * Note.
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SI_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getInvoiceById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
