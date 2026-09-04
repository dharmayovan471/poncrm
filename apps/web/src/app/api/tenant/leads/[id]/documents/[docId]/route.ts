import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteLeadDocument } from '@/server/services/lead-document.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const DELETE = withAuth<{ id: string; docId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_DOCUMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id, docId } = await ctx.params;

  const deleted = await deleteLeadDocument(tenantId, id, docId);
  await audit({ action: 'LEAD_DOCUMENT_DELETE', entity: 'LEAD', entityId: id, oldValue: deleted });

  return ok({ message: `Document "${deleted.fileName}" removed.` });
}, { actorTypes: ['TENANT_USER'] });
