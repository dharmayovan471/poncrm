import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { listAssignablePermissions } from '@/server/services/role.service';
import { ok } from '@/lib/http';

/** The catalog a tenant may actually grant — platform-only codes excluded. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.ROLE_VIEW);
  return ok(await listAssignablePermissions());
}, { actorTypes: ['TENANT_USER'] });
