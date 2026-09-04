import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { markNotificationRead } from '@/server/services/notification.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.NOTIFICATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const store = RequestContext.current();
  const { id } = await ctx.params;

  await markNotificationRead(tenantId, store.userId, id);
  return ok({ message: 'Notification marked as read.' });
}, { actorTypes: ['TENANT_USER'] });
