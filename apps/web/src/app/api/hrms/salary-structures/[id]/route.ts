import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getStructureById } from '@/server/services/salary-structure.service';
import { ok } from '@/lib/http';

/**
 * One structure with the component lines it froze when it was approved (§21).
 *
 * The lines are read back from the structure's own snapshot, not from the
 * component master, so reopening a superseded structure shows the pay as it
 * actually stood — even if the components have since been renamed or retired.
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SALARY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  return ok(await getStructureById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
