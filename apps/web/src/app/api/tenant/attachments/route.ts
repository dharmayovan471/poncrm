import { attachmentListQuerySchema, attachmentUploadMetaSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listAttachments, uploadAttachment } from '@/server/services/attachment.service';
import { audit } from '@/server/services/audit.service';
import { HttpError, ok } from '@/lib/http';

export const GET = withAuth(async (req) => {
  requirePermission(PERMISSIONS.ATTACHMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = attachmentListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listAttachments(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

/** Multipart upload — Zod can't parse `multipart/form-data`, so the metadata fields are pulled out and validated separately from the file itself. */
export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.ATTACHMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();

  const formData = await req.formData();
  const file = formData.get('file');
  if (!(file instanceof File)) throw new HttpError(422, 'A file is required', 'VALIDATION_ERROR');

  const meta = attachmentUploadMetaSchema.parse({
    scope: formData.get('scope') ?? undefined,
    leadId: formData.get('leadId') || undefined,
    opportunityId: formData.get('opportunityId') || undefined,
    productRequirementId: formData.get('productRequirementId') || undefined,
    answerId: formData.get('answerId') || undefined,
  });

  const buffer = Buffer.from(await file.arrayBuffer());
  const attachment = await uploadAttachment(
    tenantId,
    meta,
    { name: file.name, type: file.type || 'application/octet-stream', buffer },
    RequestContext.current().userId,
  );
  await audit({ action: 'ATTACHMENT_UPLOAD', entity: 'ATTACHMENT', entityId: attachment.id, newValue: { fileName: attachment.fileName, scope: attachment.scope } });

  return ok(attachment, 201);
}, { actorTypes: ['TENANT_USER'] });
