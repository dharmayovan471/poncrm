import { and, desc, eq } from 'drizzle-orm';
import { db, leadDocuments } from '../db';
import type { CreateLeadDocumentInput } from '@pon/shared';
import { NotFoundError } from '@/lib/http';

export async function listLeadDocuments(tenantId: string, leadId: string) {
  return db
    .select()
    .from(leadDocuments)
    .where(and(eq(leadDocuments.tenantId, tenantId), eq(leadDocuments.leadId, leadId)))
    .orderBy(desc(leadDocuments.createdAt));
}

export async function createLeadDocument(tenantId: string, leadId: string, input: CreateLeadDocumentInput, uploadedBy: string) {
  const [doc] = await db
    .insert(leadDocuments)
    .values({ tenantId, leadId, fileName: input.fileName, fileUrl: input.fileUrl, uploadedBy })
    .returning();
  if (!doc) throw new Error('Failed to add document');
  return doc;
}

export async function deleteLeadDocument(tenantId: string, leadId: string, docId: string) {
  const existing = await db.query.leadDocuments.findFirst({
    where: and(eq(leadDocuments.id, docId), eq(leadDocuments.tenantId, tenantId), eq(leadDocuments.leadId, leadId)),
  });
  if (!existing) throw new NotFoundError('Document');
  await db.delete(leadDocuments).where(eq(leadDocuments.id, docId));
  return existing;
}
