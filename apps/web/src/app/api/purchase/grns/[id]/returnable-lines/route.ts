import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getGrnById } from '@/server/services/grn.service';
import { getReturnableLines } from '@/server/services/purchase-return.service';
import { ok } from '@/lib/http';

/** Receipt lines with quantity still eligible to be returned — the basis for a return. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PURCHASE_RETURN_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  // Resolved through the tenant-scoped getter first, so a foreign id 404s.
  const grn = await getGrnById(tenantId, id);
  const lines = await getReturnableLines(tenantId, id);

  return ok({
    grn: {
      id: grn.id,
      grnNumber: grn.grnNumber,
      supplierId: grn.supplierId,
      warehouseId: grn.warehouseId,
      status: grn.status,
    },
    lines,
  });
}, { actorTypes: ['TENANT_USER'] });
