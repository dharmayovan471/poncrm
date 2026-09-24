import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLoan } from '@/server/services/loan.service';
import { ok } from '@/lib/http';

/** A loan with every repayment made against it — the trail behind the balance. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LOAN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getLoan(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
