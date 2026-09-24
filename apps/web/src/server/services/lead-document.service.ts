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

/* The Opportunity side of the same table — a deal keeps its own document list. */

export async function listOpportunityDocuments(tenantId: string, opportunityId: string) {
  return db
    .select()
    .from(leadDocuments)
    .where(and(eq(leadDocuments.tenantId, tenantId), eq(leadDocuments.opportunityId, opportunityId)))
    .orderBy(desc(leadDocuments.createdAt));
}

export async function createOpportunityDocument(tenantId: string, opportunityId: string, input: CreateLeadDocumentInput, uploadedBy: string) {
  const [doc] = await db
    .insert(leadDocuments)
    .values({ tenantId, opportunityId, fileName: input.fileName, fileUrl: input.fileUrl, uploadedBy })
    .returning();
  if (!doc) throw new Error('Failed to add document');
  return doc;
}

export async function deleteOpportunityDocument(tenantId: string, opportunityId: string, docId: string) {
  const existing = await db.query.leadDocuments.findFirst({
    where: and(eq(leadDocuments.id, docId), eq(leadDocuments.tenantId, tenantId), eq(leadDocuments.opportunityId, opportunityId)),
  });
  if (!existing) throw new NotFoundError('Document');
  await db.delete(leadDocuments).where(eq(leadDocuments.id, docId));
  return existing;
}

export async function deleteLeadDocument(tenantId: string, leadId: string, docId: string) {
  const existing = await db.query.leadDocuments.findFirst({
    where: and(eq(leadDocuments.id, docId), eq(leadDocuments.tenantId, tenantId), eq(leadDocuments.leadId, leadId)),
  });
  if (!existing) throw new NotFoundError('Document');
  await db.delete(leadDocuments).where(eq(leadDocuments.id, docId));
  return existing;
}
