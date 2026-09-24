import { and, eq } from 'drizzle-orm';
import { auditLogs, db, leadActivities, leadFollowUps, leadNotes } from '../db';

export interface TimelineEntry {
  kind: 'AUDIT' | 'ACTIVITY' | 'NOTE' | 'FOLLOW_UP';
  occurredAt: string;
  summary: string;
  detail?: unknown;
}

export async function getLeadTimeline(tenantId: string, leadId: string): Promise<TimelineEntry[]> {
  const [audits, activities, notes, followUps] = await Promise.all([
    db.select().from(auditLogs).where(and(eq(auditLogs.entity, 'LEAD'), eq(auditLogs.entityId, leadId))),
    db.select().from(leadActivities).where(and(eq(leadActivities.tenantId, tenantId), eq(leadActivities.leadId, leadId))),
    db.select().from(leadNotes).where(and(eq(leadNotes.tenantId, tenantId), eq(leadNotes.leadId, leadId))),
    db.select().from(leadFollowUps).where(and(eq(leadFollowUps.tenantId, tenantId), eq(leadFollowUps.leadId, leadId))),
  ]);

  const entries: TimelineEntry[] = [
    ...audits.map((a): TimelineEntry => ({
      kind: 'AUDIT',
      occurredAt: a.createdAt.toISOString(),
      summary: a.action.replace(/_/g, ' '),
      detail: { oldValue: a.oldValue, newValue: a.newValue },
    })),
    ...activities.map((a): TimelineEntry => ({
      kind: 'ACTIVITY',
      occurredAt: a.activityDate.toISOString(),
      summary: `${a.type}: ${a.subject}`,
      detail: { description: a.description },
    })),
    ...notes.map((n): TimelineEntry => ({
      kind: 'NOTE',
      occurredAt: n.createdAt.toISOString(),
      summary: 'Note added',
      detail: { note: n.note },
    })),
    ...followUps.map((f): TimelineEntry => ({
      kind: 'FOLLOW_UP',
      occurredAt: f.createdAt.toISOString(),
      summary: `Follow-up scheduled for ${f.followUpDate} (${f.status})`,
      detail: { remarks: f.remarks, status: f.status },
    })),
  ];

  return entries.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
}

/**
 * The same merged trail for an Opportunity. Reads the opportunity-scoped rows
 * of the very same tables, so a deal's Timeline tab behaves exactly as the
 * Lead's does — including the audit entries, which is where stage moves,
 * re-opens and copies show up.
 */
export async function getOpportunityTimeline(tenantId: string, opportunityId: string): Promise<TimelineEntry[]> {
  const [audits, activities, notes, followUps] = await Promise.all([
    db.select().from(auditLogs).where(and(eq(auditLogs.entity, 'OPPORTUNITY'), eq(auditLogs.entityId, opportunityId))),
    db.select().from(leadActivities).where(and(eq(leadActivities.tenantId, tenantId), eq(leadActivities.opportunityId, opportunityId))),
    db.select().from(leadNotes).where(and(eq(leadNotes.tenantId, tenantId), eq(leadNotes.opportunityId, opportunityId))),
    db.select().from(leadFollowUps).where(and(eq(leadFollowUps.tenantId, tenantId), eq(leadFollowUps.opportunityId, opportunityId))),
  ]);

  const entries: TimelineEntry[] = [
    ...audits.map((a): TimelineEntry => ({
      kind: 'AUDIT',
      occurredAt: a.createdAt.toISOString(),
      summary: a.action.replace(/_/g, ' '),
      detail: { oldValue: a.oldValue, newValue: a.newValue },
    })),
    ...activities.map((a): TimelineEntry => ({
      kind: 'ACTIVITY',
      occurredAt: a.activityDate.toISOString(),
      summary: `${a.type}: ${a.subject}`,
      detail: { description: a.description },
    })),
    ...notes.map((n): TimelineEntry => ({
      kind: 'NOTE',
      occurredAt: n.createdAt.toISOString(),
      summary: 'Note added',
      detail: { note: n.note },
    })),
    ...followUps.map((f): TimelineEntry => ({
      kind: 'FOLLOW_UP',
      occurredAt: f.createdAt.toISOString(),
      summary: `Follow-up scheduled for ${f.followUpDate} (${f.status})`,
      detail: { remarks: f.remarks, status: f.status },
    })),
  ];

  return entries.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
}
