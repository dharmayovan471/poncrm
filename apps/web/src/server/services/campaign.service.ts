import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type {
  AddCampaignMembersInput,
  CampaignListQuery,
  CampaignMemberListQuery,
  CampaignStatus,
  ChangeCampaignStatusInput,
  ConvertMemberToLeadInput,
  CreateCampaignExpenseInput,
  CreateCampaignInput,
  DecideCampaignExpenseInput,
  RecordResponseInput,
  UpdateCampaignExpenseInput,
  UpdateCampaignInput,
} from '@pon/shared';
import {
  campaignExpenses,
  campaignMembers,
  campaignTypes,
  campaigns,
  contacts,
  customers,
  db,
  leads,
  marketingChannels,
  users,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { resolveDefaultStatus, resolveDefaultStage } from './crm-resolver.service';

const MONEY = 2;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;

function notDeleted() {
  return isNull(campaigns.deletedAt);
}

/**
 * Which status a campaign may move to next.
 *
 * A completed or cancelled campaign is terminal: reopening it would let spend
 * and responses accrue against a period that has already been reported.
 */
const ALLOWED_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  DRAFT: ['SCHEDULED', 'RUNNING', 'CANCELLED'],
  SCHEDULED: ['RUNNING', 'DRAFT', 'CANCELLED'],
  RUNNING: ['PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['RUNNING', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

/** Only posted expenses count as spend — a draft is an intention, not a cost. */
async function postedSpend(tenantId: string, campaignId: string) {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${campaignExpenses.amount}), 0)` })
    .from(campaignExpenses)
    .where(
      and(
        eq(campaignExpenses.tenantId, tenantId),
        eq(campaignExpenses.campaignId, campaignId),
        eq(campaignExpenses.status, 'POSTED'),
        isNull(campaignExpenses.deletedAt),
      ),
    );
  return round2(num(row?.total));
}

export async function listCampaigns(tenantId: string, query: CampaignListQuery) {
  const conditions: SQL[] = [eq(campaigns.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(or(ilike(campaigns.campaignName, `%${query.search}%`), ilike(campaigns.campaignNumber, `%${query.search}%`))!);
  }
  if (query.status) conditions.push(eq(campaigns.status, query.status));
  if (query.campaignTypeId) conditions.push(eq(campaigns.campaignTypeId, query.campaignTypeId));
  if (query.channelId) conditions.push(eq(campaigns.channelId, query.channelId));
  if (query.ownerId) conditions.push(eq(campaigns.ownerId, query.ownerId));
  if (query.dateFrom) conditions.push(gte(campaigns.startDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(campaigns.endDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    campaignName: campaigns.campaignName,
    startDate: campaigns.startDate,
    plannedBudget: campaigns.plannedBudget,
    createdAt: campaigns.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        campaign: campaigns,
        campaignTypeName: campaignTypes.name,
        channelName: marketingChannels.name,
        ownerFirstName: users.firstName,
        ownerLastName: users.lastName,
        // Counted in the query so the list does not fire one request per row.
        memberCount: sql<number>`(
          select count(*)::int from campaign_members m where m.campaign_id = ${campaigns.id}
        )`,
        leadCount: sql<number>`(
          select count(*)::int from leads l where l.campaign_id = ${campaigns.id} and l.deleted_at is null
        )`,
        actualExpense: sql<string>`(
          select coalesce(sum(e.amount), 0) from campaign_expenses e
          where e.campaign_id = ${campaigns.id} and e.status = 'POSTED' and e.deleted_at is null
        )`,
      })
      .from(campaigns)
      .leftJoin(campaignTypes, eq(campaignTypes.id, campaigns.campaignTypeId))
      .leftJoin(marketingChannels, eq(marketingChannels.id, campaigns.channelId))
      .leftJoin(users, eq(users.id, campaigns.ownerId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(campaigns).where(where),
  ]);

  const items = rows.map(({ campaign, ...joined }) => ({
    ...campaign,
    ...joined,
    actualExpense: round2(num(joined.actualExpense)).toFixed(MONEY),
    remainingBudget: round2(num(campaign.plannedBudget) - num(joined.actualExpense)).toFixed(MONEY),
  }));

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getCampaignById(tenantId: string, id: string) {
  const [row] = await db
    .select({
      campaign: campaigns,
      campaignTypeName: campaignTypes.name,
      channelName: marketingChannels.name,
      ownerFirstName: users.firstName,
      ownerLastName: users.lastName,
    })
    .from(campaigns)
    .leftJoin(campaignTypes, eq(campaignTypes.id, campaigns.campaignTypeId))
    .leftJoin(marketingChannels, eq(marketingChannels.id, campaigns.channelId))
    .leftJoin(users, eq(users.id, campaigns.ownerId))
    .where(and(eq(campaigns.id, id), eq(campaigns.tenantId, tenantId), notDeleted()))
    .limit(1);

  if (!row) throw new NotFoundError('Campaign');

  const metrics = await getCampaignMetrics(tenantId, id, row.campaign);
  const { campaign, ...joined } = row;
  return { ...campaign, ...joined, metrics, allowedTransitions: ALLOWED_TRANSITIONS[campaign.status] };
}

/**
 * Campaign performance. Every figure is derived, never stored — a campaign's
 * cost-per-lead has to change when an expense is reversed.
 */
export async function getCampaignMetrics(
  tenantId: string,
  campaignId: string,
  campaign?: typeof campaigns.$inferSelect,
) {
  const record = campaign ?? (await db.query.campaigns.findFirst({
    where: and(eq(campaigns.id, campaignId), eq(campaigns.tenantId, tenantId), notDeleted()),
  }));
  if (!record) throw new NotFoundError('Campaign');

  const [members, generated, spend] = await Promise.all([
    db
      .select({ response: campaignMembers.response, total: count() })
      .from(campaignMembers)
      .where(and(eq(campaignMembers.tenantId, tenantId), eq(campaignMembers.campaignId, campaignId)))
      .groupBy(campaignMembers.response),
    db
      .select({
        leads: count(),
        // Attribution is by lead status behaviour, so a renamed status still counts.
        converted: sql<number>`sum(case when exists (
          select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour = 'CONVERTED'
        ) then 1 else 0 end)::int`,
        convertedValue: sql<string>`coalesce(sum(${leads.convertedValue}), 0)`,
      })
      .from(leads)
      .where(and(eq(leads.tenantId, tenantId), eq(leads.campaignId, campaignId), isNull(leads.deletedAt))),
    postedSpend(tenantId, campaignId),
  ]);

  const byResponse = Object.fromEntries(members.map((m) => [m.response, m.total]));
  const audienceSize = members.reduce((s, m) => s + m.total, 0);
  const responded = audienceSize - (byResponse['PENDING'] ?? 0);

  const leadsGenerated = generated[0]?.leads ?? 0;
  const converted = generated[0]?.converted ?? 0;
  const revenue = round2(num(generated[0]?.convertedValue));
  const budget = num(record.plannedBudget);

  return {
    audienceSize,
    responded,
    // Rates are over the audience actually targeted; an empty campaign is 0,
    // not a division by zero dressed up as 100%.
    responseRate: audienceSize === 0 ? 0 : round2((responded / audienceSize) * 100),
    byResponse,

    leadsGenerated,
    convertedLeads: converted,
    conversionRate: leadsGenerated === 0 ? 0 : round2((converted / leadsGenerated) * 100),

    plannedBudget: budget.toFixed(MONEY),
    actualExpense: spend.toFixed(MONEY),
    remainingBudget: round2(budget - spend).toFixed(MONEY),
    revenue: revenue.toFixed(MONEY),

    // Cost per lead/conversion is undefined rather than zero when nothing was
    // generated — "₹0 per lead" would read as free rather than as no data.
    costPerLead: leadsGenerated === 0 ? null : round2(spend / leadsGenerated).toFixed(MONEY),
    costPerConversion: converted === 0 ? null : round2(spend / converted).toFixed(MONEY),
    roi: spend === 0 ? null : round2(((revenue - spend) / spend) * 100),
  };
}

export async function createCampaign(tenantId: string, input: CreateCampaignInput, createdBy: string) {
  return db.transaction(async (tx) => {
    const campaignNumber = input.campaignNumber?.trim() || (await allocateDocumentNumber(tx, tenantId, 'CAMPAIGN'));
    const { plannedBudget, expectedRevenue, campaignNumber: _n, ...rest } = input;

    const [campaign] = await tx
      .insert(campaigns)
      .values({
        ...rest,
        tenantId,
        campaignNumber,
        plannedBudget: plannedBudget.toFixed(MONEY),
        expectedRevenue: expectedRevenue.toFixed(MONEY),
        createdBy,
      })
      .returning();

    if (!campaign) throw new Error('Failed to create campaign');
    return campaign;
  });
}

export async function updateCampaign(tenantId: string, id: string, input: UpdateCampaignInput, updatedBy: string) {
  const existing = await getCampaignById(tenantId, id);
  if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
    throw new ConflictError(`A ${existing.status.toLowerCase()} campaign can no longer be edited`);
  }

  const { plannedBudget, expectedRevenue, ...rest } = input;
  const [updated] = await db
    .update(campaigns)
    .set({
      ...rest,
      ...(plannedBudget === undefined ? {} : { plannedBudget: plannedBudget.toFixed(MONEY) }),
      ...(expectedRevenue === undefined ? {} : { expectedRevenue: expectedRevenue.toFixed(MONEY) }),
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(campaigns.id, id), eq(campaigns.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/** Moves a campaign through its lifecycle, refusing transitions that skip reality. */
export async function changeCampaignStatus(
  tenantId: string,
  id: string,
  input: ChangeCampaignStatusInput,
  updatedBy: string,
) {
  const existing = await getCampaignById(tenantId, id);
  const allowed = ALLOWED_TRANSITIONS[existing.status];

  if (!allowed.includes(input.status)) {
    throw new ConflictError(
      allowed.length === 0
        ? `A ${existing.status.toLowerCase()} campaign is finished and cannot change status`
        : `A ${existing.status.toLowerCase()} campaign can only move to: ${allowed.join(', ')}`,
    );
  }

  const [updated] = await db
    .update(campaigns)
    .set({
      status: input.status,
      // Stamped once, on the first run — a pause and resume is not a relaunch.
      launchedAt: input.status === 'RUNNING' && !existing.launchedAt ? new Date() : existing.launchedAt,
      completedAt: input.status === 'COMPLETED' ? new Date() : existing.completedAt,
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(campaigns.id, id), eq(campaigns.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteCampaign(tenantId: string, id: string, deletedBy: string) {
  const existing = await getCampaignById(tenantId, id);
  await db
    .update(campaigns)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(campaigns.id, id), eq(campaigns.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Audience                                                            */
/* ------------------------------------------------------------------ */

export async function listCampaignMembers(tenantId: string, campaignId: string, query: CampaignMemberListQuery) {
  await getCampaignById(tenantId, campaignId);

  const conditions: SQL[] = [eq(campaignMembers.tenantId, tenantId), eq(campaignMembers.campaignId, campaignId)];
  if (query.response) conditions.push(eq(campaignMembers.response, query.response));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: campaignMembers.id,
        leadId: campaignMembers.leadId,
        contactId: campaignMembers.contactId,
        response: campaignMembers.response,
        respondedAt: campaignMembers.respondedAt,
        remarks: campaignMembers.remarks,
        leadName: leads.leadName,
        leadNumber: leads.leadNumber,
        contactName: contacts.contactName,
        customerName: customers.customerName,
      })
      .from(campaignMembers)
      .leftJoin(leads, eq(leads.id, campaignMembers.leadId))
      .leftJoin(contacts, eq(contacts.id, campaignMembers.contactId))
      .leftJoin(customers, eq(customers.id, contacts.customerId))
      .where(where)
      .orderBy(asc(campaignMembers.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(campaignMembers).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/**
 * Adds people to a campaign's audience.
 *
 * Ids are re-checked against the tenant, and members already present are
 * skipped rather than failing the batch — re-running an audience build after
 * adding a few leads is the normal case, not an error.
 */
export async function addCampaignMembers(
  tenantId: string,
  campaignId: string,
  input: AddCampaignMembersInput,
  createdBy: string,
) {
  const campaign = await getCampaignById(tenantId, campaignId);
  if (campaign.status === 'COMPLETED' || campaign.status === 'CANCELLED') {
    throw new ConflictError('A finished campaign cannot take new audience members');
  }

  const leadIds = [...new Set(input.leadIds ?? [])];
  const contactIds = [...new Set(input.contactIds ?? [])];

  if (leadIds.length > 0) {
    const valid = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.tenantId, tenantId), inArray(leads.id, leadIds), isNull(leads.deletedAt)));
    if (valid.length !== leadIds.length) throw new ConflictError('One or more leads do not exist');
  }
  if (contactIds.length > 0) {
    const valid = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.tenantId, tenantId), inArray(contacts.id, contactIds), isNull(contacts.deletedAt)));
    if (valid.length !== contactIds.length) throw new ConflictError('One or more contacts do not exist');
  }

  const existing = await db
    .select({ leadId: campaignMembers.leadId, contactId: campaignMembers.contactId })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.tenantId, tenantId), eq(campaignMembers.campaignId, campaignId)));

  const haveLeads = new Set(existing.map((e) => e.leadId).filter(Boolean));
  const haveContacts = new Set(existing.map((e) => e.contactId).filter(Boolean));

  const newLeads = leadIds.filter((id) => !haveLeads.has(id));
  const newContacts = contactIds.filter((id) => !haveContacts.has(id));

  if (newLeads.length + newContacts.length === 0) {
    return { added: 0, skipped: leadIds.length + contactIds.length };
  }

  await db.insert(campaignMembers).values([
    ...newLeads.map((leadId) => ({ tenantId, campaignId, leadId, createdBy })),
    ...newContacts.map((contactId) => ({ tenantId, campaignId, contactId, createdBy })),
  ]);

  return {
    added: newLeads.length + newContacts.length,
    skipped: leadIds.length + contactIds.length - newLeads.length - newContacts.length,
  };
}

export async function recordMemberResponse(
  tenantId: string,
  memberId: string,
  input: RecordResponseInput,
  updatedBy: string,
) {
  const [member] = await db
    .select()
    .from(campaignMembers)
    .where(and(eq(campaignMembers.id, memberId), eq(campaignMembers.tenantId, tenantId)))
    .limit(1);
  if (!member) throw new NotFoundError('Campaign member');

  const [updated] = await db
    .update(campaignMembers)
    .set({
      response: input.response,
      // PENDING means "no response yet", so it carries no timestamp.
      respondedAt: input.response === 'PENDING' ? null : new Date(),
      remarks: input.remarks,
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(campaignMembers.id, memberId), eq(campaignMembers.tenantId, tenantId)))
    .returning();

  return { before: member, after: updated! };
}

export async function removeCampaignMember(tenantId: string, memberId: string) {
  const [member] = await db
    .select()
    .from(campaignMembers)
    .where(and(eq(campaignMembers.id, memberId), eq(campaignMembers.tenantId, tenantId)))
    .limit(1);
  if (!member) throw new NotFoundError('Campaign member');

  await db.delete(campaignMembers).where(and(eq(campaignMembers.id, memberId), eq(campaignMembers.tenantId, tenantId)));
  return member;
}

/**
 * Turns a campaign member into a CRM lead, attributed to the campaign.
 *
 * This is the Marketing → CRM handover: the lead carries the campaign id and
 * the campaign's own lead source, so campaign reporting and source reporting
 * agree instead of double-counting the same lead two ways.
 *
 * Deliberately allowed after the campaign closes, unlike adding new audience
 * members. Someone replying to last month's mailer is a real response from an
 * audience the campaign already paid to reach, and refusing it would lose the
 * lead rather than the attribution. Growing the audience after the fact would
 * instead change what the campaign was measured against.
 */
export async function convertMemberToLead(
  tenantId: string,
  memberId: string,
  input: ConvertMemberToLeadInput,
  createdBy: string,
) {
  const [member] = await db
    .select({
      member: campaignMembers,
      contactName: contacts.contactName,
      contactEmail: contacts.email,
      contactMobile: contacts.mobile,
      customerName: customers.customerName,
    })
    .from(campaignMembers)
    .leftJoin(contacts, eq(contacts.id, campaignMembers.contactId))
    .leftJoin(customers, eq(customers.id, contacts.customerId))
    .where(and(eq(campaignMembers.id, memberId), eq(campaignMembers.tenantId, tenantId)))
    .limit(1);
  if (!member) throw new NotFoundError('Campaign member');

  if (member.member.leadId) {
    throw new ConflictError('This audience member is already a lead');
  }

  const campaign = await getCampaignById(tenantId, member.member.campaignId);
  const defaultStatus = await resolveDefaultStatus(tenantId);
  const defaultStage = await resolveDefaultStage(tenantId);

  const leadName = input.leadName || member.contactName || member.customerName;
  if (!leadName) throw new ConflictError('A lead name is required — this member has no contact to take it from');

  return db.transaction(async (tx) => {
    const leadNumber = await allocateDocumentNumber(tx, tenantId, 'LEAD');

    const [lead] = await tx
      .insert(leads)
      .values({
        tenantId,
        leadNumber,
        leadName,
        companyName: input.companyName ?? member.customerName ?? undefined,
        contactPerson: member.contactName ?? undefined,
        email: input.email || member.contactEmail || undefined,
        mobile: input.mobile || member.contactMobile || undefined,
        leadStatusId: defaultStatus.id,
        leadStageId: defaultStage?.id,
        // Attribution, both ways: the campaign and the source it represents.
        campaignId: campaign.id,
        leadSourceId: campaign.leadSourceId ?? undefined,
        territoryId: campaign.territoryId ?? undefined,
        salesTeamId: campaign.salesTeamId ?? undefined,
        assignedTo: campaign.ownerId ?? undefined,
        expectedValue: input.expectedValue === undefined ? undefined : input.expectedValue.toFixed(MONEY),
        createdBy,
      })
      .returning();

    if (!lead) throw new Error('Failed to create lead from campaign member');

    // The member now points at its lead and counts as converted.
    await tx
      .update(campaignMembers)
      .set({ leadId: lead.id, response: 'CONVERTED', respondedAt: new Date(), updatedBy: createdBy, updatedAt: new Date() })
      .where(eq(campaignMembers.id, memberId));

    return { lead, campaign };
  });
}

/* ------------------------------------------------------------------ */
/* Expenses                                                            */
/* ------------------------------------------------------------------ */

export async function listCampaignExpenses(tenantId: string, campaignId: string) {
  await getCampaignById(tenantId, campaignId);
  return db
    .select()
    .from(campaignExpenses)
    .where(
      and(
        eq(campaignExpenses.tenantId, tenantId),
        eq(campaignExpenses.campaignId, campaignId),
        isNull(campaignExpenses.deletedAt),
      ),
    )
    .orderBy(desc(campaignExpenses.expenseDate));
}

export async function createCampaignExpense(
  tenantId: string,
  campaignId: string,
  input: CreateCampaignExpenseInput,
  createdBy: string,
) {
  const campaign = await getCampaignById(tenantId, campaignId);
  if (campaign.status === 'CANCELLED') {
    throw new ConflictError('A cancelled campaign cannot take new expenses');
  }

  return db.transaction(async (tx) => {
    const expenseNumber = await allocateDocumentNumber(tx, tenantId, 'CAMPAIGN_EXPENSE');
    const [expense] = await tx
      .insert(campaignExpenses)
      .values({ ...input, tenantId, campaignId, expenseNumber, amount: input.amount.toFixed(MONEY), createdBy })
      .returning();
    return expense!;
  });
}

async function getExpenseById(tenantId: string, expenseId: string) {
  const [expense] = await db
    .select()
    .from(campaignExpenses)
    .where(and(eq(campaignExpenses.id, expenseId), eq(campaignExpenses.tenantId, tenantId), isNull(campaignExpenses.deletedAt)))
    .limit(1);
  if (!expense) throw new NotFoundError('Campaign expense');
  return expense;
}

export async function updateCampaignExpense(
  tenantId: string,
  expenseId: string,
  input: UpdateCampaignExpenseInput,
  updatedBy: string,
) {
  const existing = await getExpenseById(tenantId, expenseId);
  // Once approved the amount has been signed off; changing it afterwards would
  // put an unapproved figure into the campaign's spend.
  if (existing.status !== 'DRAFT' && existing.status !== 'REJECTED') {
    throw new ConflictError(`A ${existing.status.toLowerCase()} expense can no longer be edited`);
  }

  const { amount, ...rest } = input;
  const [updated] = await db
    .update(campaignExpenses)
    .set({
      ...rest,
      ...(amount === undefined ? {} : { amount: amount.toFixed(MONEY) }),
      // An edited rejection goes back to draft so it must be resubmitted.
      status: existing.status === 'REJECTED' ? 'DRAFT' : existing.status,
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(campaignExpenses.id, expenseId), eq(campaignExpenses.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function submitCampaignExpense(tenantId: string, expenseId: string, updatedBy: string) {
  const existing = await getExpenseById(tenantId, expenseId);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a draft expense can be submitted (current status: ${existing.status})`);
  }

  const [updated] = await db
    .update(campaignExpenses)
    .set({ status: 'SUBMITTED', updatedBy, updatedAt: new Date() })
    .where(and(eq(campaignExpenses.id, expenseId), eq(campaignExpenses.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function decideCampaignExpense(
  tenantId: string,
  expenseId: string,
  input: DecideCampaignExpenseInput,
  approverId: string,
) {
  const existing = await getExpenseById(tenantId, expenseId);
  if (existing.status !== 'SUBMITTED') {
    throw new ConflictError(`Only a submitted expense can be decided (current status: ${existing.status})`);
  }

  const [updated] = await db
    .update(campaignExpenses)
    .set({
      status: input.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED',
      approvedById: approverId,
      approvedAt: new Date(),
      approvalComments: input.comments,
      updatedBy: approverId,
      updatedAt: new Date(),
    })
    .where(and(eq(campaignExpenses.id, expenseId), eq(campaignExpenses.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/** Posting is what makes an expense count against the campaign's budget. */
export async function postCampaignExpense(tenantId: string, expenseId: string, updatedBy: string) {
  const existing = await getExpenseById(tenantId, expenseId);
  if (existing.status !== 'APPROVED') {
    throw new ConflictError(`Only an approved expense can be posted (current status: ${existing.status})`);
  }

  const [updated] = await db
    .update(campaignExpenses)
    .set({ status: 'POSTED', postedAt: new Date(), updatedBy, updatedAt: new Date() })
    .where(and(eq(campaignExpenses.id, expenseId), eq(campaignExpenses.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}
