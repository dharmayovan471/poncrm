import { PERMISSIONS, segmentPreviewQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { previewSegment } from '@/server/services/segment.service';
import { ok } from '@/lib/http';

/**
 * Who a segment reaches right now. Pass a channel to see the consent split —
 * the sample then shows only people who may actually be contacted on it.
 */
export const GET = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SEGMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const { searchParams } = new URL(req.url);
  const query = segmentPreviewQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await previewSegment(tenantId, id, query));
}, { actorTypes: ['TENANT_USER'] });
