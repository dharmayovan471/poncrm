import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listNotifications } from '@/server/services/notification.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.NOTIFICATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const store = RequestContext.current();
  const notifications = await listNotifications(tenantId, store.userId);
  return ok(notifications);
}, { actorTypes: ['TENANT_USER'] });
