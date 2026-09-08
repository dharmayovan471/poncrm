import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteEmployeeDocument } from '@/server/services/employee-document.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const DELETE = withAuth<{ id: string; docId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_DOCUMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id, docId } = await ctx.params;

  const removed = await deleteEmployeeDocument(tenantId, id, docId);
  await audit({ action: 'EMPLOYEE_DOCUMENT_DELETE', entity: 'EMPLOYEE', entityId: id, oldValue: { fileName: removed.fileName } });

  return ok({ message: `${removed.fileName} removed.` });
}, { actorTypes: ['TENANT_USER'] });
