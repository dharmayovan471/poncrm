import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLocationTree } from '@/server/services/warehouse-location.service';
import { ok } from '@/lib/http';

/** Zones → racks → bin counts for one warehouse. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LOCATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getLocationTree(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
