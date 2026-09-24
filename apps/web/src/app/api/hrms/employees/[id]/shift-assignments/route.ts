import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listAssignments } from '@/server/services/shift.service';
import { ok } from '@/lib/http';

/** An employee's shift history — which shift applied over which dates (§25). */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SHIFT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok({ items: await listAssignments(tenantId, id) });
}, { actorTypes: ['TENANT_USER'] });
