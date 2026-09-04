import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getRequisitionById } from '@/server/services/requisition.service';
import { getRequisitionLinesForRfq } from '@/server/services/rfq.service';
import { ok } from '@/lib/http';

/** Requisition lines, shaped for pre-loading into a new RFQ. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.RFQ_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  // Tenant-scoped getter first, so a foreign id 404s rather than leaking lines.
  await getRequisitionById(tenantId, id);
  return ok(await getRequisitionLinesForRfq(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });