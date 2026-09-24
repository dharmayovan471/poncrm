import { and, desc, eq } from 'drizzle-orm';
import { db, leadActivities } from '../db';
import type { CreateLeadActivityInput } from '@pon/shared';

export async function listLeadActivities(tenantId: string, leadId: string) {
  return db
    .select()
    .from(leadActivities)
    .where(and(eq(leadActivities.tenantId, tenantId), eq(leadActivities.leadId, leadId)))
    .orderBy(desc(leadActivities.activityDate));
}

export async function createLeadActivity(tenantId: string, leadId: string, input: CreateLeadActivityInput, createdBy: string) {
  const [activity] = await db
    .insert(leadActivities)
    .values({
      tenantId,
      leadId,
      type: input.type,
      subject: input.subject,
      description: input.description,
      activityDate: input.activityDate ? new Date(input.activityDate) : new Date(),
      createdBy,
    })
    .returning();
  if (!activity) throw new Error('Failed to create activity');
  return activity;
}

/* The Opportunity side of the same table — a deal keeps its own activity trail. */

export async function listOpportunityActivities(tenantId: string, opportunityId: string) {
  return db
    .select()
    .from(leadActivities)
    .where(and(eq(leadActivities.tenantId, tenantId), eq(leadActivities.opportunityId, opportunityId)))
    .orderBy(desc(leadActivities.activityDate));
}

export async function createOpportunityActivity(tenantId: string, opportunityId: string, input: CreateLeadActivityInput, createdBy: string) {
  const [activity] = await db
    .insert(leadActivities)
    .values({
      tenantId,
      opportunityId,
      type: input.type,
      subject: input.subject,
      description: input.description,
      activityDate: input.activityDate ? new Date(input.activityDate) : new Date(),
      createdBy,
    })
    .returning();
  if (!activity) throw new Error('Failed to create activity');
  return activity;
}
