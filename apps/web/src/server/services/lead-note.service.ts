import { and, desc, eq } from 'drizzle-orm';
import { db, leadNotes } from '../db';
import type { CreateLeadNoteInput } from '@pon/shared';

export async function listLeadNotes(tenantId: string, leadId: string) {
  return db
    .select()
    .from(leadNotes)
    .where(and(eq(leadNotes.tenantId, tenantId), eq(leadNotes.leadId, leadId)))
    .orderBy(desc(leadNotes.createdAt));
}

export async function createLeadNote(tenantId: string, leadId: string, input: CreateLeadNoteInput, createdBy: string) {
  const [note] = await db.insert(leadNotes).values({ tenantId, leadId, note: input.note, createdBy }).returning();
  if (!note) throw new Error('Failed to create note');
  return note;
}
