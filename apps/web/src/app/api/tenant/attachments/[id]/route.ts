import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteAttachment } from '@/server/services/attachment.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.ATTACHMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteAttachment(tenantId, id);
  await audit({ action: 'ATTACHMENT_DELETE', entity: 'ATTACHMENT', entityId: id, oldValue: { fileName: removed.fileName } });

  return ok({ message: `${removed.fileName} removed` });
}, { actorTypes: ['TENANT_USER'] });
