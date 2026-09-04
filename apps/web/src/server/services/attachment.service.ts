import { and, desc, eq, isNull } from 'drizzle-orm';
import type { AttachmentListQuery, AttachmentUploadMeta } from '@pon/shared';
import { attachments, db, leads, opportunities, productRequirementAnswers, productRequirements, tenants } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { buildKey, deleteFile, isS3Configured, streamFile, uploadFile } from './s3-storage.service';

function notDeleted() {
  return isNull(attachments.deletedAt);
}

/** Resolves the lead/opportunity a `scope`+parent-id combination ultimately belongs to, validating tenant ownership along the way. */
async function resolveOwningParent(tenantId: string, meta: AttachmentUploadMeta): Promise<{ leadId?: string; opportunityId?: string }> {
  if (meta.scope === 'COMMON') {
    if (meta.leadId) {
      const row = await db.query.leads.findFirst({ where: and(eq(leads.id, meta.leadId), eq(leads.tenantId, tenantId), isNull(leads.deletedAt)) });
      if (!row) throw new ConflictError('That lead does not exist');
      return { leadId: meta.leadId };
    }
    const row = await db.query.opportunities.findFirst({ where: and(eq(opportunities.id, meta.opportunityId!), eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)) });
    if (!row) throw new ConflictError('That opportunity does not exist');
    return { opportunityId: meta.opportunityId };
  }

  const requirement = await db.query.productRequirements.findFirst({
    where: and(eq(productRequirements.id, meta.productRequirementId!), eq(productRequirements.tenantId, tenantId), isNull(productRequirements.deletedAt)),
  });
  if (!requirement) throw new ConflictError('That product requirement does not exist');

  if (meta.scope === 'QUESTION_ANSWER') {
    const answer = await db.query.productRequirementAnswers.findFirst({
      where: and(eq(productRequirementAnswers.id, meta.answerId!), eq(productRequirementAnswers.tenantId, tenantId), eq(productRequirementAnswers.productRequirementId, requirement.id)),
    });
    if (!answer) throw new ConflictError('That answer does not exist');
  }

  return { leadId: requirement.leadId ?? undefined, opportunityId: requirement.opportunityId ?? undefined };
}

function selectAttachments() {
  return db.select().from(attachments);
}

export async function listAttachments(tenantId: string, query: AttachmentListQuery) {
  const conditions = [eq(attachments.tenantId, tenantId), notDeleted()];
  if (query.scope) conditions.push(eq(attachments.scope, query.scope));
  if (query.leadId) conditions.push(eq(attachments.leadId, query.leadId));
  if (query.opportunityId) conditions.push(eq(attachments.opportunityId, query.opportunityId));
  if (query.productRequirementId) conditions.push(eq(attachments.productRequirementId, query.productRequirementId));
  if (query.answerId) conditions.push(eq(attachments.answerId, query.answerId));

  return selectAttachments().where(and(...conditions)).orderBy(desc(attachments.createdAt));
}

export async function uploadAttachment(tenantId: string, meta: AttachmentUploadMeta, file: { name: string; type: string; buffer: Buffer }, uploadedBy: string) {
  if (!isS3Configured()) {
    throw new ConflictError('File storage is not configured yet — ask an administrator to finish the S3 setup.');
  }

  const parent = await resolveOwningParent(tenantId, meta);
  const [tenant, entity] = await Promise.all([
    db.query.tenants.findFirst({ where: eq(tenants.id, tenantId) }),
    parent.leadId
      ? db.query.leads.findFirst({ where: eq(leads.id, parent.leadId) })
      : db.query.opportunities.findFirst({ where: eq(opportunities.id, parent.opportunityId!) }),
  ]);
  if (!tenant || !entity) throw new NotFoundError('Parent record');

  const entityLabel = 'leadNumber' in entity ? entity.leadNumber : entity.opportunityNumber;
  const key = buildKey(tenant.tenantCode, entityLabel, file.name);
  const { storageKey } = await uploadFile(key, file.type, file.buffer);

  const [row] = await db
    .insert(attachments)
    .values({
      tenantId,
      scope: meta.scope,
      leadId: meta.scope === 'COMMON' ? parent.leadId : undefined,
      opportunityId: meta.scope === 'COMMON' ? parent.opportunityId : undefined,
      productRequirementId: meta.scope !== 'COMMON' ? meta.productRequirementId : undefined,
      answerId: meta.scope === 'QUESTION_ANSWER' ? meta.answerId : undefined,
      fileName: file.name,
      mimeType: file.type,
      fileSizeBytes: file.buffer.byteLength,
      storageKey,
      uploadedBy,
    })
    .returning();
  if (!row) throw new ConflictError('Failed to record the upload');
  return row;
}

async function getAttachmentOrThrow(tenantId: string, id: string) {
  const row = await db.query.attachments.findFirst({ where: and(eq(attachments.id, id), eq(attachments.tenantId, tenantId), notDeleted()) });
  if (!row) throw new NotFoundError('Attachment');
  return row;
}

export async function downloadAttachment(tenantId: string, id: string) {
  const attachment = await getAttachmentOrThrow(tenantId, id);
  if (!attachment.storageKey) throw new ConflictError('This file was never fully uploaded');
  const stream = await streamFile(attachment.storageKey);
  return { attachment, stream };
}

export async function deleteAttachment(tenantId: string, id: string) {
  const attachment = await getAttachmentOrThrow(tenantId, id);
  if (attachment.storageKey && isS3Configured()) {
    await deleteFile(attachment.storageKey);
  }
  await db.update(attachments).set({ deletedAt: new Date() }).where(and(eq(attachments.id, id), eq(attachments.tenantId, tenantId)));
  return attachment;
}
