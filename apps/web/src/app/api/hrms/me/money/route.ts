import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSelfMoney } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/** What the employee owes the company and what the company owes them, in one read. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getSelfMoney(tenantId));
}, { actorTypes: ['TENANT_USER'] });
