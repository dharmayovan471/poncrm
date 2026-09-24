import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listRevisions, listStructures } from '@/server/services/salary-structure.service';
import { ok } from '@/lib/http';

/**
 * An employee's full salary history and its revision trail (§21 "maintain
 * salary history", §22).
 *
 * Gated on SALARY_VIEW rather than EMPLOYEE_VIEW: being allowed to see someone's
 * record is not the same as being allowed to see what they are paid (§58).
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SALARY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const [structures, revisions] = await Promise.all([
    listStructures(tenantId, id),
    listRevisions(tenantId, id),
  ]);

  return ok({ structures, revisions });
}, { actorTypes: ['TENANT_USER'] });
