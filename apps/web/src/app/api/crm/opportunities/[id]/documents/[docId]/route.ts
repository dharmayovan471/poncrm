import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteOpportunityDocument } from '@/server/services/lead-document.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const DELETE = withAuth<{ id: string; docId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id, docId } = await ctx.params;

  const removed = await deleteOpportunityDocument(tenantId, id, docId);
  await audit({ action: 'OPPORTUNITY_DOCUMENT_DELETE', entity: 'OPPORTUNITY', entityId: id, oldValue: removed });

  return ok({ message: 'Document removed' });
}, { actorTypes: ['TENANT_USER'] });
