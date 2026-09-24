import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSettlement } from '@/server/services/exit.service';
import { ok } from '@/lib/http';

/** The settlement with every line, in the order it prints. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FNF_PROCESS);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getSettlement(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
