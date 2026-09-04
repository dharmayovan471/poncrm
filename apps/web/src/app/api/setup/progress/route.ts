import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSetupProgress } from '@/server/services/setup-progress.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.SETUP_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getSetupProgress(tenantId));
}, { actorTypes: ['TENANT_USER'] });
