import { and, asc, count, eq, gte, isNull, lte, type SQL } from 'drizzle-orm';
import { db, leadFollowUps, leads, opportunities } from '../db';
import type { CompleteFollowUpInput, CreateLeadFollowUpInput, EditFollowUpInput, FollowUpListQuery } from '@pon/shared';
import { ConflictError, NotFoundError } from '@/lib/http';
import { refreshPredictionInBackground } from './ai/prediction.service';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

type FollowUpParent = { leadId?: string; opportunityId?: string };

function parentCondition(parent: FollowUpParent): SQL {
  return parent.leadId ? eq(leadFollowUps.leadId, parent.leadId) : eq(leadFollowUps.opportunityId, parent.opportunityId!);
}

async function assertFollowUpParentBelongsToTenant(tenantId: string, parent: FollowUpParent) {
  if (parent.leadId) {
    const row = await db.query.leads.findFirst({ where: and(eq(leads.id, parent.leadId), eq(leads.tenantId, tenantId), isNull(leads.deletedAt)) });
    if (!row) throw new NotFoundError('Lead');
  } else {
    const row = await db.query.opportunities.findFirst({ where: and(eq(opportunities.id, parent.opportunityId!), eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)) });
    if (!row) throw new NotFoundError('Opportunity');
  }
}

export async function listFollowUpsForParent(tenantId: string, parent: FollowUpParent) {
  return db
    .select()
    .from(leadFollowUps)
    .where(and(eq(leadFollowUps.tenantId, tenantId), parentCondition(parent)))
    .orderBy(asc(leadFollowUps.followUpDate));
}

export async function createLeadFollowUp(tenantId: string, parent: FollowUpParent, input: CreateLeadFollowUpInput, createdBy: string) {
  await assertFollowUpParentBelongsToTenant(tenantId, parent);

  const [followUp] = await db
    .insert(leadFollowUps)
    .values({
      tenantId,
      leadId: parent.leadId,
      opportunityId: parent.opportunityId,
      followUpDate: input.followUpDate,
      followUpTime: input.followUpTime,
      followUpType: input.followUpType,
      remarks: input.remarks,
      assignedTo: input.assignedTo,
      createdBy,
    })
    .returning();
  if (!followUp) throw new Error('Failed to create follow-up');
  refreshParentPrediction(tenantId, followUp);
  return followUp;
}

/** A follow-up belongs to exactly one of a lead or a deal; re-score whichever it is. */
function refreshParentPrediction(tenantId: string, followUp: { leadId: string | null; opportunityId: string | null }): void {
  if (followUp.leadId) refreshPredictionInBackground(tenantId, 'LEAD', followUp.leadId);
  else if (followUp.opportunityId) refreshPredictionInBackground(tenantId, 'OPPORTUNITY', followUp.opportunityId);
}

async function getFollowUpOrThrow(tenantId: string, id: string) {
  const followUp = await db.query.leadFollowUps.findFirst({ where: and(eq(leadFollowUps.id, id), eq(leadFollowUps.tenantId, tenantId)) });
  if (!followUp) throw new NotFoundError('Follow-up');
  return followUp;
}

/** The related record's own name — resolved once, for display, whichever of the two link columns is set. */
const relatedNameSelect = { leadName: leads.leadName, opportunityName: opportunities.opportunityName };

export async function listFollowUps(tenantId: string, query: FollowUpListQuery) {
  const conditions = [eq(leadFollowUps.tenantId, tenantId)];
  const todayStr = today();

  if (query.filter === 'today') {
    conditions.push(eq(leadFollowUps.followUpDate, todayStr), eq(leadFollowUps.status, 'PENDING'));
  } else if (query.filter === 'overdue') {
    conditions.push(lte(leadFollowUps.followUpDate, todayStr), eq(leadFollowUps.status, 'PENDING'));
  } else if (query.filter === 'upcoming') {
    conditions.push(gte(leadFollowUps.followUpDate, todayStr), eq(leadFollowUps.status, 'PENDING'));
  }

  const where = and(...conditions);
  const [items, totalRows] = await Promise.all([
    db
      .select({ followUp: leadFollowUps, ...relatedNameSelect })
      .from(leadFollowUps)
      // Left joins: a follow-up has exactly one of leadId/opportunityId, never both.
      .leftJoin(leads, eq(leads.id, leadFollowUps.leadId))
      .leftJoin(opportunities, eq(opportunities.id, leadFollowUps.opportunityId))
      .where(where)
      .orderBy(asc(leadFollowUps.followUpDate))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(leadFollowUps).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;

  return {
    items: items.map((row) => ({ ...row.followUp, leadName: row.leadName, leadNumber: null, relatedName: row.leadName ?? row.opportunityName })),
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function editFollowUp(tenantId: string, id: string, input: EditFollowUpInput, updatedBy: string) {
  const existing = await getFollowUpOrThrow(tenantId, id);
  if (existing.status !== 'PENDING') {
    throw new ConflictError(`A ${existing.status.toLowerCase()} follow-up can no longer be edited`);
  }
  const [updated] = await db
    .update(leadFollowUps)
    .set({
      followUpDate: input.followUpDate,
      followUpTime: input.followUpTime,
      followUpType: input.followUpType,
      remarks: input.remarks,
      assignedTo: input.assignedTo,
      updatedBy,
      updatedAt: new Date(),
    })
    .where(eq(leadFollowUps.id, id))
    .returning();
  return { before: existing, after: updated! };
}

export async function completeFollowUp(tenantId: string, id: string, input: CompleteFollowUpInput, updatedBy: string) {
  const existing = await getFollowUpOrThrow(tenantId, id);
  if (existing.status !== 'PENDING') {
    throw new ConflictError(`This follow-up is already ${existing.status.toLowerCase()}`);
  }
  const [updated] = await db
    .update(leadFollowUps)
    .set({ status: 'COMPLETED', completedAt: new Date(), outcome: input.outcome, nextAction: input.nextAction, updatedBy, updatedAt: new Date() })
    .where(eq(leadFollowUps.id, id))
    .returning();

  // Follow-up engagement feeds the score directly, so completing one makes the
  // parent's stored prediction stale.
  refreshParentPrediction(tenantId, updated!);

  return { before: existing, after: updated! };
}

export async function cancelFollowUp(tenantId: string, id: string, cancelledReason: string, updatedBy: string) {
  const existing = await getFollowUpOrThrow(tenantId, id);
  if (existing.status !== 'PENDING') {
    throw new ConflictError(`This follow-up is already ${existing.status.toLowerCase()}`);
  }
  const [updated] = await db
    .update(leadFollowUps)
    .set({ status: 'CANCELLED', cancelledReason, updatedBy, updatedAt: new Date() })
    .where(eq(leadFollowUps.id, id))
    .returning();
  return { before: existing, after: updated! };
}

/** Due today or overdue, still pending — used to synthesize follow-up reminder notifications live. */
export async function getDueFollowUps(tenantId: string) {
  const rows = await db
    .select({ followUp: leadFollowUps, ...relatedNameSelect })
    .from(leadFollowUps)
    .leftJoin(leads, eq(leads.id, leadFollowUps.leadId))
    .leftJoin(opportunities, eq(opportunities.id, leadFollowUps.opportunityId))
    .where(and(eq(leadFollowUps.tenantId, tenantId), eq(leadFollowUps.status, 'PENDING'), lte(leadFollowUps.followUpDate, today())));
  return rows.map((row) => ({ followUp: row.followUp, leadName: row.leadName ?? row.opportunityName ?? 'Unknown' }));
}
