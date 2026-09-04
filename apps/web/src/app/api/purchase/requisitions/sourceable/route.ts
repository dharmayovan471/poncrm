import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listSourceableRequisitions } from '@/server/services/requisition.service';
import { ok } from '@/lib/http';

/** Approved requisitions that can still be turned into an RFQ. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.RFQ_CREATE);
  const tenantId = RequestContext.requireTenantId();
  return ok(await listSourceableRequisitions(tenantId));
}, { actorTypes: ['TENANT_USER'] });