import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getGrnById } from '@/server/services/grn.service';
import { ok } from '@/lib/http';

/**
 * Read-only. A posted GRN has already moved stock, so there is deliberately
 * no PATCH or DELETE — a correction is a Purchase Return, which posts its
 * own reversing ledger entries (later phase).
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.GRN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getGrnById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
