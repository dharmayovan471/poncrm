import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type {
  ApplySegmentInput,
  ConsentChannel,
  ContactCriteria,
  CreateSegmentInput,
  LeadCriteria,
  SegmentListQuery,
  SegmentPreviewQuery,
  UpdateSegmentInput,
} from '@pon/shared';
import { contactCriteriaSchema, leadCriteriaSchema } from '@pon/shared';
import {
  audienceSegments,
  campaignMembers,
  campaigns,
  contacts,
  customers,
  db,
  leads,
  marketingChannels,
} from '../db';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { ConflictError, isUniqueViolation, NotFoundError } from '@/lib/http';
import { consentBreakdown, findOptedOut } from './consent.service';

/** Non-empty values only — an empty array is not a filter, it is an omission. */
function present(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/**
 * Lead criteria as SQL.
 *
 * Each list is an OR within itself (`in`), and the conditions AND together —
 * "hot or warm leads, in the South, worth over 50k".
 */
function leadConditions(tenantId: string, criteria: LeadCriteria): SQL[] {
  const conditions: SQL[] = [eq(leads.tenantId, tenantId), isNull(leads.deletedAt)];

  const lists: Array<[unknown, AnyPgColumn]> = [
    [criteria.leadStatusIds, leads.leadStatusId],
    [criteria.leadStageIds, leads.leadStageId],
    [criteria.leadSourceIds, leads.leadSourceId],
    [criteria.leadTemperatureIds, leads.leadTemperatureId],
    [criteria.industryIds, leads.industryId],
    [criteria.territoryIds, leads.territoryId],
    [criteria.salesTeamIds, leads.salesTeamId],
    [criteria.assignedTo, leads.assignedTo],
  ];
  for (const [value, column] of lists) {
    if (present(value)) conditions.push(inArray(column, value as string[]));
  }

  if (present(criteria.createdFrom)) conditions.push(gte(leads.createdAt, new Date(criteria.createdFrom!)));
  if (present(criteria.createdTo)) conditions.push(lte(leads.createdAt, new Date(criteria.createdTo!)));
  if (present(criteria.minExpectedValue)) {
    conditions.push(gte(leads.expectedValue, String(criteria.minExpectedValue)));
  }
  if (present(criteria.maxExpectedValue)) {
    conditions.push(lte(leads.expectedValue, String(criteria.maxExpectedValue)));
  }
  if (present(criteria.city)) conditions.push(ilike(leads.city, `%${criteria.city}%`));
  if (present(criteria.state)) conditions.push(ilike(leads.state, `%${criteria.state}%`));

  // Reachability: a blank string is as unreachable as a null, so both are excluded.
  if (criteria.hasEmail === true) conditions.push(and(isNotNull(leads.email), ne(leads.email, ''))!);
  if (criteria.hasMobile === true) conditions.push(and(isNotNull(leads.mobile), ne(leads.mobile, ''))!);

  return conditions;
}

function contactConditions(tenantId: string, criteria: ContactCriteria): SQL[] {
  const conditions: SQL[] = [eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt), eq(contacts.isActive, true)];

  if (present(criteria.customerIds)) conditions.push(inArray(contacts.customerId, criteria.customerIds!));
  if (present(criteria.customerTypeIds)) conditions.push(inArray(customers.customerTypeId, criteria.customerTypeIds!));
  if (present(criteria.industryIds)) conditions.push(inArray(customers.industryId, criteria.industryIds!));
  if (present(criteria.territoryIds)) conditions.push(inArray(customers.territoryId, criteria.territoryIds!));
  if (criteria.isPrimary === true) conditions.push(eq(contacts.isPrimary, true));
  if (present(criteria.city)) conditions.push(ilike(customers.city, `%${criteria.city}%`));
  if (present(criteria.state)) conditions.push(ilike(customers.state, `%${criteria.state}%`));

  if (criteria.hasEmail === true) conditions.push(and(isNotNull(contacts.email), ne(contacts.email, ''))!);
  if (criteria.hasMobile === true) conditions.push(and(isNotNull(contacts.mobile), ne(contacts.mobile, ''))!);

  return conditions;
}

/** Parses the stored blob against the schema for its subject type. */
function parseCriteria(subjectType: 'LEADS' | 'CONTACTS', raw: unknown) {
  const schema = subjectType === 'LEADS' ? leadCriteriaSchema : contactCriteriaSchema;
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new ConflictError('This segment’s filters are no longer valid. Edit it and save again.');
  }
  return parsed.data;
}

/** Everyone the segment currently matches. Recomputed on every call, by design. */
export async function resolveSegmentMembers(
  tenantId: string,
  segment: typeof audienceSegments.$inferSelect,
  limit = 1000,
) {
  if (segment.subjectType === 'LEADS') {
    const criteria = parseCriteria('LEADS', segment.criteria) as LeadCriteria;
    const rows = await db
      .select({
        id: leads.id,
        name: leads.leadName,
        reference: leads.leadNumber,
        email: leads.email,
        mobile: leads.mobile,
        company: leads.companyName,
      })
      .from(leads)
      .where(and(...leadConditions(tenantId, criteria)))
      .orderBy(desc(leads.createdAt))
      .limit(limit);
    return { subject: 'lead' as const, rows };
  }

  const criteria = parseCriteria('CONTACTS', segment.criteria) as ContactCriteria;
  const rows = await db
    .select({
      id: contacts.id,
      name: contacts.contactName,
      reference: customers.customerCode,
      email: contacts.email,
      mobile: contacts.mobile,
      company: customers.customerName,
    })
    .from(contacts)
    .innerJoin(customers, eq(customers.id, contacts.customerId))
    .where(and(...contactConditions(tenantId, criteria)))
    .orderBy(desc(contacts.createdAt))
    .limit(limit);
  return { subject: 'contact' as const, rows };
}

/* ------------------------------------------------------------------ */
/* CRUD                                                                */
/* ------------------------------------------------------------------ */

export async function listSegments(tenantId: string, query: SegmentListQuery) {
  const conditions: SQL[] = [eq(audienceSegments.tenantId, tenantId), isNull(audienceSegments.deletedAt)];
  if (query.search) {
    conditions.push(or(ilike(audienceSegments.name, `%${query.search}%`), ilike(audienceSegments.code, `%${query.search}%`))!);
  }
  if (query.subjectType) conditions.push(eq(audienceSegments.subjectType, query.subjectType));
  if (query.isActive !== undefined) conditions.push(eq(audienceSegments.isActive, query.isActive));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(audienceSegments)
      .where(where)
      .orderBy(asc(audienceSegments.name))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(audienceSegments).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getSegmentById(tenantId: string, id: string) {
  const [segment] = await db
    .select()
    .from(audienceSegments)
    .where(and(eq(audienceSegments.id, id), eq(audienceSegments.tenantId, tenantId), isNull(audienceSegments.deletedAt)))
    .limit(1);
  if (!segment) throw new NotFoundError('Segment');
  return segment;
}

export async function createSegment(tenantId: string, input: CreateSegmentInput, createdBy: string) {
  try {
    const [segment] = await db
      .insert(audienceSegments)
      .values({ ...input, tenantId, createdBy })
      .returning();
    if (!segment) throw new ConflictError('Failed to create segment');
    return segment;
  } catch (error) {
    // The partial unique index is what actually guarantees one live segment per
    // code; catching its violation turns the race into a 409 rather than a 500.
    if (isUniqueViolation(error)) throw new ConflictError(`A segment with code ${input.code} already exists`);
    throw error;
  }
}

export async function updateSegment(tenantId: string, id: string, input: UpdateSegmentInput, updatedBy: string) {
  const existing = await getSegmentById(tenantId, id);

  // Re-validate criteria against the subject type, which is not editable.
  if (input.criteria !== undefined) parseCriteria(existing.subjectType, input.criteria);

  const [updated] = await db
    .update(audienceSegments)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(audienceSegments.id, id), eq(audienceSegments.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteSegment(tenantId: string, id: string, deletedBy: string) {
  const existing = await getSegmentById(tenantId, id);
  await db
    .update(audienceSegments)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(audienceSegments.id, id), eq(audienceSegments.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Preview and apply                                                   */
/* ------------------------------------------------------------------ */

/**
 * Who this segment reaches right now, split by consent.
 *
 * The sample deliberately shows only reachable people. Someone checking a
 * segment before launching a campaign should not have to notice that a name in
 * the preview will be silently dropped at send time.
 */
export async function previewSegment(tenantId: string, id: string, query: SegmentPreviewQuery) {
  const segment = await getSegmentById(tenantId, id);
  const { subject, rows } = await resolveSegmentMembers(tenantId, segment);
  const ids = rows.map((r) => r.id);

  if (!query.channel) {
    return {
      segment,
      total: ids.length,
      reachable: ids.length,
      channel: null,
      consent: null,
      sample: rows.slice(0, query.sampleSize),
    };
  }

  const [optedOut, breakdown] = await Promise.all([
    findOptedOut(tenantId, query.channel, subject, ids),
    consentBreakdown(tenantId, query.channel, subject, ids),
  ]);
  const reachableRows = rows.filter((r) => !optedOut.has(r.id));

  return {
    segment,
    total: ids.length,
    reachable: reachableRows.length,
    channel: query.channel,
    consent: breakdown,
    sample: reachableRows.slice(0, query.sampleSize),
  };
}

/**
 * Copies a segment's current members into a campaign's audience.
 *
 * The campaign's own channel decides which consent applies — an SMS campaign
 * must respect SMS opt-outs, not email ones. A channel with no consent mapping
 * (a website banner, a search ad) reaches nobody in particular, so no exclusion
 * applies and the caller is told so rather than left guessing.
 */
export async function applySegmentToCampaign(
  tenantId: string,
  campaignId: string,
  input: ApplySegmentInput,
  createdBy: string,
) {
  const [campaign] = await db
    .select({ campaign: campaigns, consentChannel: marketingChannels.consentChannel })
    .from(campaigns)
    .leftJoin(marketingChannels, eq(marketingChannels.id, campaigns.channelId))
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.tenantId, tenantId), isNull(campaigns.deletedAt)))
    .limit(1);
  if (!campaign) throw new NotFoundError('Campaign');

  if (campaign.campaign.status === 'COMPLETED' || campaign.campaign.status === 'CANCELLED') {
    throw new ConflictError('A finished campaign cannot take new audience members');
  }

  const segment = await getSegmentById(tenantId, input.segmentId);
  if (!segment.isActive) throw new ConflictError('That segment is inactive');

  const { subject, rows } = await resolveSegmentMembers(tenantId, segment, input.limit);
  const ids = rows.map((r) => r.id);

  const channel = campaign.consentChannel as ConsentChannel | null;
  let excludedForConsent = 0;
  let eligible = ids;

  if (channel && !input.includeOptedOut) {
    const optedOut = await findOptedOut(tenantId, channel, subject, ids);
    eligible = ids.filter((id) => !optedOut.has(id));
    excludedForConsent = ids.length - eligible.length;
  }

  // Already-present members are skipped, so re-applying a segment after it has
  // grown adds only the newcomers.
  const existing = await db
    .select({ leadId: campaignMembers.leadId, contactId: campaignMembers.contactId })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.tenantId, tenantId), eq(campaignMembers.campaignId, campaignId)));
  const already = new Set(
    existing.map((e) => (subject === 'lead' ? e.leadId : e.contactId)).filter((id): id is string => !!id),
  );
  const toAdd = eligible.filter((id) => !already.has(id));

  if (toAdd.length > 0) {
    await db.insert(campaignMembers).values(
      toAdd.map((id) => ({
        tenantId,
        campaignId,
        ...(subject === 'lead' ? { leadId: id } : { contactId: id }),
        createdBy,
      })),
    );
  }

  return {
    matched: ids.length,
    added: toAdd.length,
    skippedExisting: eligible.length - toAdd.length,
    excludedForConsent,
    // Null tells the caller no consent rule applied, which is different from
    // "a rule applied and excluded nobody".
    consentChannel: channel,
  };
}
