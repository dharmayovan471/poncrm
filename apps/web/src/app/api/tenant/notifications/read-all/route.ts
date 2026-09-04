import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { markAllNotificationsRead } from '@/server/services/notification.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth(async () => {
  requirePermission(PERMISSIONS.NOTIFICATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const store = RequestContext.current();

  await markAllNotificationsRead(tenantId, store.userId);
  return ok({ message: 'All notifications marked as read.' });
}, { actorTypes: ['TENANT_USER'] });
