import { registerEmployeeDocumentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listEmployeeDocuments, uploadEmployeeDocument } from '@/server/services/employee-document.service';
import { requireEmployeeViewOrSelfService } from '@/server/services/hr-scope.service';
import { audit } from '@/server/services/audit.service';
import { HttpError, ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requireEmployeeViewOrSelfService();
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listEmployeeDocuments(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

/** Multipart upload — Zod can't parse `multipart/form-data`, so metadata is validated separately from the file (same pattern as attachments/route.ts). */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_DOCUMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const formData = await req.formData();
  const file = formData.get('file');
  if (!(file instanceof File)) throw new HttpError(422, 'A file is required', 'VALIDATION_ERROR');

  const meta = registerEmployeeDocumentSchema.parse({
    documentTypeId: formData.get('documentTypeId') || undefined,
    fileName: file.name,
    mimeType: file.type || undefined,
    fileSizeBytes: file.size,
    issueDate: formData.get('issueDate') || undefined,
    expiryDate: formData.get('expiryDate') || undefined,
  });

  const buffer = Buffer.from(await file.arrayBuffer());
  const document = await uploadEmployeeDocument(
    tenantId,
    id,
    { documentTypeId: meta.documentTypeId, issueDate: meta.issueDate, expiryDate: meta.expiryDate },
    { name: file.name, type: file.type || 'application/octet-stream', buffer },
    RequestContext.current().userId,
  );
  await audit({ action: 'EMPLOYEE_DOCUMENT_UPLOAD', entity: 'EMPLOYEE', entityId: id, newValue: { fileName: document.fileName } });

  return ok(document, 201);
}, { actorTypes: ['TENANT_USER'] });
