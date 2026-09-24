import { PERMISSIONS, verifyEmployeeDocumentSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteEmployeeDocument, verifyEmployeeDocument } from '@/server/services/employee-document.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Document verification workflow (§3) — Verified/Rejected, stamping who and when. */
export const PATCH = withAuth<{ id: string; docId: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_DOCUMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id, docId } = await ctx.params;
  const input = verifyEmployeeDocumentSchema.parse(await req.json());

  const updated = await verifyEmployeeDocument(tenantId, id, docId, input, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_DOCUMENT_VERIFY', entity: 'EMPLOYEE', entityId: id, newValue: { docId, verificationStatus: input.verificationStatus } });

  return ok(updated);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string; docId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_DOCUMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id, docId } = await ctx.params;

  const removed = await deleteEmployeeDocument(tenantId, id, docId);
  await audit({ action: 'EMPLOYEE_DOCUMENT_DELETE', entity: 'EMPLOYEE', entityId: id, oldValue: { fileName: removed.fileName } });

  return ok({ message: `${removed.fileName} removed.` });
}, { actorTypes: ['TENANT_USER'] });
