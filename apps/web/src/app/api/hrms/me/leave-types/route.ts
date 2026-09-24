import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listSelfLeaveTypes } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/**
 * The leave types the apply form offers.
 *
 * Carries each type's rules — half days, notice, document, maximum run — so the
 * form can say what is allowed rather than letting somebody find out by being
 * rejected.
 */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  return ok(await listSelfLeaveTypes(tenantId));
}, { actorTypes: ['TENANT_USER'] });
