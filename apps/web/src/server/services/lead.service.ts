import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { customerDivisions, customers, db, leads,
  leadSources,
  leadStages,
  leadStatuses,
  leadTemperatures,
  users,
} from '../db';
import type { CreateLeadInput, LeadListQuery, UpdateLeadInput } from '@pon/shared';
import { allocateDocumentNumber } from './document-numbering.service';
import { requirementMatchesSearch } from './crm-search.service';
import { refreshPredictionInBackground } from './ai/prediction.service';
import { assertDivisionSelection, getDivisionCode } from './customer-division.service';
import { ConflictError, NotFoundError } from '@/lib/http';
import {
  resolveDefaultStage,
  assertLeadMastersBelongToTenant,
  resolveDefaultStatus,
  resolveStageByBehaviour,
  resolveStatusByBehaviour,
} from './crm-resolver.service';

function notDeleted() {
  return isNull(leads.deletedAt);
}

/** `excludeId` lets an edit check for duplicates among *other* leads, without a lead always matching itself. */
export async function findDuplicateLead(tenantId: string, email?: string, mobile?: string, excludeId?: string) {
  if (!email && !mobile) return null;
  const matchConditions = [];
  if (email) matchConditions.push(eq(leads.email, email));
  if (mobile) matchConditions.push(eq(leads.mobile, mobile));

  const conditions = [eq(leads.tenantId, tenantId), notDeleted(), or(...matchConditions)];
  if (excludeId) conditions.push(ne(leads.id, excludeId));

  return db.query.leads.findFirst({ where: and(...conditions) });
}

/** Powers both the live "is this number taken?" check and the create/update duplicate guard. `excludeId` lets an edit check against every *other* lead. */
export async function findLeadByNumber(tenantId: string, leadNumber: string, excludeId?: string) {
  const conditions = [eq(leads.tenantId, tenantId), notDeleted(), eq(leads.leadNumber, leadNumber)];
  if (excludeId) conditions.push(ne(leads.id, excludeId));
  return db.query.leads.findFirst({ where: and(...conditions) });
}

/** Distinguishes the lead-number unique-violation from any other so the message names the actual conflicting field, and closes the race a pre-check alone cannot. */
function conflictFromLeadNumberViolation(error: unknown, leadNumber: string): unknown {
  for (let cur: unknown = error, d = 0; cur && d < 5; d += 1) {
    const c = cur as { code?: string; constraint?: string };
    if (c.code === '23505' && c.constraint === 'leads_tenant_lead_number_idx') {
      return new ConflictError(`Lead number "${leadNumber}" is already in use`);
    }
    cur = (cur as { cause?: unknown }).cause;
  }
  return error;
}

export function buildLeadFilterConditions(
  tenantId: string,
  query: Pick<
    LeadListQuery,
    | 'search'
    | 'leadStatusId'
    | 'leadStageId'
    | 'leadTemperatureId'
    | 'leadSourceId'
    | 'territoryId'
    | 'salesTeamId'
    | 'industryId'
    | 'productId'
    | 'behaviour'
    | 'followUpFilter'
    | 'assignedTo'
    | 'dateFrom'
    | 'dateTo'
    | 'customerId'
    | 'divisionId'
    | 'customerCategory'
    | 'dateBasis'
    | 'companyName'
    | 'customerTypeIds'
    | 'customerStatus'
    | 'divisionIds'
    | 'contactPersonIds'
    | 'assignedToIds'
    | 'productTypeIds'
    | 'requirementStatus'
    | 'followUpStatus'
    | 'followUpType'
    | 'followUpAssignedTo'
    | 'nextFollowUpDate'
    | 'overdueFollowUpsOnly'
  >,
) {
  const conditions = [eq(leads.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(
        ilike(leads.leadName, `%${query.search}%`),
        ilike(leads.companyName, `%${query.search}%`),
        ilike(leads.contactPerson, `%${query.search}%`),
        ilike(leads.leadNumber, `%${query.search}%`),
        ilike(leads.email, `%${query.search}%`),
        ilike(leads.mobile, `%${query.search}%`),
        ilike(leads.productInterest, `%${query.search}%`),
        // A lead that has since converted is still found by the number of
        // the opportunity it became.
        sql`exists (select 1 from opportunities o where o.lead_id = ${leads.id} and o.opportunity_number ilike ${`%${query.search}%`})`,
        // MPN / model / requirement description live on the requirement lines, not here.
        requirementMatchesSearch(leads.id, 'lead_id', query.search),
      )!,
    );
  }
  if (query.companyName) conditions.push(ilike(leads.companyName, `%${query.companyName}%`));
  if (query.leadStatusId) conditions.push(eq(leads.leadStatusId, query.leadStatusId));
  if (query.leadStageId) conditions.push(eq(leads.leadStageId, query.leadStageId));
  if (query.leadTemperatureId) conditions.push(eq(leads.leadTemperatureId, query.leadTemperatureId));
  if (query.leadSourceId) conditions.push(eq(leads.leadSourceId, query.leadSourceId));
  if (query.territoryId) conditions.push(eq(leads.territoryId, query.territoryId));
  if (query.salesTeamId) conditions.push(eq(leads.salesTeamId, query.salesTeamId));
  if (query.industryId) conditions.push(eq(leads.industryId, query.industryId));
  if (query.customerId) conditions.push(eq(leads.customerId, query.customerId));
  if (query.divisionId) conditions.push(eq(leads.divisionId, query.divisionId));
  if (query.customerCategory) conditions.push(eq(leads.customerCategory, query.customerCategory));
  if (query.divisionIds?.length) conditions.push(inArray(leads.divisionId, query.divisionIds));
  if (query.assignedTo) conditions.push(eq(leads.assignedTo, query.assignedTo));
  if (query.assignedToIds?.length) conditions.push(inArray(leads.assignedTo, query.assignedToIds));

  // The linked Customer's own type/status — a lead with no Customer yet
  // (the ordinary case before conversion) never matches either.
  if (query.customerTypeIds?.length || query.customerStatus) {
    const customerConditions: SQL[] = [];
    if (query.customerTypeIds?.length) {
      const typeIds = sql.join(query.customerTypeIds.map((id) => sql`${id}`), sql`, `);
      customerConditions.push(sql`c.customer_type_id in (${typeIds})`);
    }
    if (query.customerStatus) customerConditions.push(sql`c.status = ${query.customerStatus}`);
    conditions.push(
      sql`exists (select 1 from customers c where c.id = ${leads.customerId} and ${and(...customerConditions)})`,
    );
  }

  // A named contact on the lead, not the free-text `contactPerson` column.
  // The id list is built with `sql.join` rather than interpolated directly:
  // Drizzle expands an interpolated array into a parameter *list* (`$3, $4`),
  // which `in (...)` cannot use directly without the parentheses it supplies.
  if (query.contactPersonIds?.length) {
    const ids = sql.join(query.contactPersonIds.map((id) => sql`${id}`), sql`, `);
    conditions.push(sql`exists (select 1 from contacts ct where ct.lead_id = ${leads.id} and ct.id in (${ids}))`);
  }

  if (query.productId) {
    conditions.push(
      sql`exists (select 1 from product_requirements pr where pr.lead_id = ${leads.id} and pr.product_id = ${query.productId} and pr.deleted_at is null)`,
    );
  }
  if (query.productTypeIds?.length) {
    const typeIds = sql.join(query.productTypeIds.map((id) => sql`${id}`), sql`, `);
    conditions.push(
      sql`exists (select 1 from product_requirements pr where pr.lead_id = ${leads.id} and pr.deleted_at is null and pr.product_type_id in (${typeIds}))`,
    );
  }
  if (query.requirementStatus) {
    conditions.push(
      sql`exists (select 1 from product_requirements pr where pr.lead_id = ${leads.id} and pr.deleted_at is null and pr.feasibility_status = ${query.requirementStatus})`,
    );
  }

  // Filtering by meaning rather than by row: "show me everything converted",
  // whatever this tenant calls it. `PIPELINE` is not a real behaviour any
  // status row carries — see the schema comment — so it gets its own branch
  // rather than an equality check.
  if (query.behaviour === 'PIPELINE') {
    conditions.push(
      sql`not exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour in ('LOST', 'CONVERTED'))`,
    );
  } else if (query.behaviour) {
    conditions.push(
      sql`exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour = ${query.behaviour})`,
    );
  }
  // Each value names exactly one dashboard tile — see the schema comment for
  // what each means. Kept as a chain of exact matches, not overlapping
  // ranges, so a click always shows precisely what was counted.
  if (query.followUpFilter === 'today') {
    conditions.push(
      sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.status = 'PENDING' and lfu.follow_up_date = current_date)`,
    );
  } else if (query.followUpFilter === 'overdue') {
    conditions.push(
      sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.status = 'PENDING' and lfu.follow_up_date < current_date)`,
    );
  } else if (query.followUpFilter === 'dueOrOverdue') {
    conditions.push(
      sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.status = 'PENDING' and lfu.follow_up_date <= current_date)`,
    );
  } else if (query.followUpFilter === 'upcoming') {
    conditions.push(
      sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.status = 'PENDING' and lfu.follow_up_date > current_date)`,
    );
  } else if (query.followUpFilter === 'completed') {
    conditions.push(
      sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.status = 'COMPLETED')`,
    );
  }
  // The follow-up filters below name a follow-up row directly, independent of
  // the today/overdue quick view above — a tenant can combine "type = Demo"
  // with "overdue" to ask "which demos have slipped". Written as literal `lfu.`
  // column references throughout, not Drizzle column objects: once a table is
  // aliased in raw SQL, Postgres only accepts that alias, not the real table
  // name Drizzle would otherwise render.
  if (query.followUpStatus || query.followUpType || query.followUpAssignedTo || query.nextFollowUpDate) {
    const fu: SQL[] = [];
    if (query.followUpStatus) fu.push(sql`lfu.status = ${query.followUpStatus}`);
    if (query.followUpType) fu.push(sql`lfu.follow_up_type = ${query.followUpType}`);
    if (query.followUpAssignedTo) fu.push(sql`lfu.assigned_to = ${query.followUpAssignedTo}`);
    if (query.nextFollowUpDate) fu.push(sql`lfu.follow_up_date = ${query.nextFollowUpDate}`);
    conditions.push(
      sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and ${and(...fu)})`,
    );
  }
  if (query.overdueFollowUpsOnly) {
    conditions.push(
      sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.status = 'PENDING' and lfu.follow_up_date < current_date)`,
    );
  }

  // `dateBasis` picks what the range is measured against: when a lead was
  // created, or when it next has a follow-up scheduled.
  if (query.dateBasis === 'FOLLOW_UP') {
    if (query.dateFrom || query.dateTo) {
      const fu: SQL[] = [];
      if (query.dateFrom) fu.push(sql`lfu.follow_up_date >= ${query.dateFrom}`);
      if (query.dateTo) fu.push(sql`lfu.follow_up_date <= ${query.dateTo}`);
      conditions.push(
        sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and ${and(...fu)})`,
      );
    }
  } else {
    if (query.dateFrom) conditions.push(gte(leads.createdAt, new Date(query.dateFrom)));
    if (query.dateTo) conditions.push(lte(leads.createdAt, new Date(query.dateTo)));
  }
  return and(...conditions);
}

export async function listLeads(tenantId: string, query: LeadListQuery) {
  const where = buildLeadFilterConditions(tenantId, query);
  const sortColumn = {
    leadName: leads.leadName,
    createdAt: leads.createdAt,
    // Sort by the master's display order, so a tenant's own ordering of
    // statuses is what the column sorts by rather than alphabetical labels.
    status: leadStatuses.sortOrder,
    temperature: leadTemperatures.sortOrder,
    expectedClosingDate: leads.expectedClosingDate,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  // Correlated scalar subqueries for the nearest PENDING follow-up per lead.
  // Written with the literal, unaliased "leads" table name rather than
  // interpolating ${leads.id} — Drizzle only qualifies interpolated columns
  // when the outer query has a join, and relying on that has bitten this
  // codebase before (see marketing-reports.ts / md-dashboard.service.ts).
  // This query already joins on the masters below, but the literal form is
  // kept anyway so the subquery can't silently self-correlate if that ever changes.
  const nextFollowUpDate = sql<string | null>`(
    select lfu.follow_up_date from lead_follow_ups lfu
    where lfu.lead_id = "leads"."id" and lfu.status = 'PENDING'
    order by lfu.follow_up_date asc limit 1
  )`;
  const nextFollowUpType = sql<string | null>`(
    select lfu.follow_up_type from lead_follow_ups lfu
    where lfu.lead_id = "leads"."id" and lfu.status = 'PENDING'
    order by lfu.follow_up_date asc limit 1
  )`;
  const nextFollowUpRemarks = sql<string | null>`(
    select lfu.remarks from lead_follow_ups lfu
    where lfu.lead_id = "leads"."id" and lfu.status = 'PENDING'
    order by lfu.follow_up_date asc limit 1
  )`;
  // The list's "CRM Product" badge — first product line's name plus a total
  // count, so the UI can render "ERP +2 more" without a second request per row.
  const firstProductName = sql<string | null>`(
    select p.product_name from product_requirements pr
    join products p on p.id = pr.product_id
    where pr.lead_id = "leads"."id" and pr.deleted_at is null
    order by pr.created_at asc limit 1
  )`;
  const productCount = sql<number>`(
    select count(*) from product_requirements pr
    where pr.lead_id = "leads"."id" and pr.deleted_at is null
  )`;

  const [items, totalRows] = await Promise.all([
    db
      .select({
        lead: leads,
        statusName: leadStatuses.name,
        statusColour: leadStatuses.colour,
        statusBehaviour: leadStatuses.behaviour,
        stageName: leadStages.name,
        stageColour: leadStages.colour,
        stageProbability: leadStages.probabilityPercent,
        temperatureName: leadTemperatures.name,
        temperatureColour: leadTemperatures.colour,
        sourceName: leadSources.name,
        // Names for the list table's Customer/Division/Owner columns —
        // joined here rather than resolved client-side, so the table never
        // has to guess at a division belonging to a customer it hasn't
        // loaded (see the Lead Dashboard's `getRecentLeads`, same pattern).
        customerName: customers.customerName,
        customerCode: customers.customerCode,
        divisionName: customerDivisions.divisionName,
        divisionCode: customerDivisions.divisionCode,
        ownerName: sql<string | null>`coalesce(${users.firstName} || ' ' || ${users.lastName}, null)`,
        nextFollowUpDate,
        nextFollowUpType,
        nextFollowUpRemarks,
        firstProductName,
        productCount,
      })
      .from(leads)
      // Left joins throughout: a lead captured before a master existed, or one
      // whose classification was cleared, must still appear in the list.
      .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
      .leftJoin(leadStages, eq(leadStages.id, leads.leadStageId))
      .leftJoin(leadTemperatures, eq(leadTemperatures.id, leads.leadTemperatureId))
      .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
      .leftJoin(customers, eq(customers.id, leads.customerId))
      .leftJoin(customerDivisions, eq(customerDivisions.id, leads.divisionId))
      .leftJoin(users, eq(users.id, leads.assignedTo))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(leads).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  const rows = items.map(({ lead, ...master }) => ({ ...lead, ...master }));

  return { items: rows, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getLeadById(tenantId: string, id: string) {
  // Joined rather than a bare row read: the detail screen gates its actions on
  // the status *behaviour*, which only exists on the master.
  const [row] = await db
    .select({
      lead: leads,
      statusName: leadStatuses.name,
      statusColour: leadStatuses.colour,
      statusBehaviour: leadStatuses.behaviour,
      stageName: leadStages.name,
      stageColour: leadStages.colour,
      stageProbability: leadStages.probabilityPercent,
      temperatureName: leadTemperatures.name,
      temperatureColour: leadTemperatures.colour,
      sourceName: leadSources.name,
    })
    .from(leads)
    .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
    .leftJoin(leadStages, eq(leadStages.id, leads.leadStageId))
    .leftJoin(leadTemperatures, eq(leadTemperatures.id, leads.leadTemperatureId))
    .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
    .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId), notDeleted()))
    .limit(1);

  if (!row) throw new NotFoundError('Lead');
  const { lead, ...master } = row;
  return { ...lead, ...master };
}

export async function createLead(tenantId: string, input: CreateLeadInput, createdBy: string) {
  await assertLeadMastersBelongToTenant(tenantId, input);
  await assertDivisionSelection(tenantId, input.customerId, input.divisionId);
  const divisionCode = await getDivisionCode(tenantId, input.divisionId);

  if (!input.confirmDuplicate) {
    const duplicate = await findDuplicateLead(tenantId, input.email || undefined, input.mobile || undefined);
    if (duplicate) {
      throw new ConflictError(`Possible duplicate: an existing lead "${duplicate.leadName}" (${duplicate.leadNumber}) has a matching email or mobile`);
    }
  }

  // A lead has to land somewhere: use the tenant's default status/stage when
  // the caller does not name one.
  const defaultStatus = await resolveDefaultStatus(tenantId);
  const defaultStage = await resolveDefaultStage(tenantId);

  const created = await db.transaction(async (tx) => {
    // A manually-typed number wins; otherwise the tenant's configured series
    // supplies the next one. The unique index (not a pre-check) is what
    // actually closes the race between two concurrent manual entries — see
    // `conflictFromLeadNumberViolation` below.
    const leadNumber = input.leadNumber?.trim() || (await allocateDocumentNumber(tx, tenantId, 'LEAD', { divisionCode }));
    try {
      const [lead] = await tx
        .insert(leads)
        .values({
          tenantId,
          leadNumber,
          leadName: input.leadName,
          companyName: input.companyName,
          customerId: input.customerId,
          customerCategory: input.customerCategory,
          divisionId: input.divisionId,
          contactPerson: input.contactPerson,
          email: input.email || undefined,
          mobile: input.mobile,
          alternateMobile: input.alternateMobile,
          leadSourceId: input.leadSourceId,
          leadStatusId: input.leadStatusId ?? defaultStatus.id,
          leadStageId: input.leadStageId ?? defaultStage?.id,
          leadTemperatureId: input.leadTemperatureId,
          industryId: input.industryId,
          territoryId: input.territoryId,
          salesTeamId: input.salesTeamId,
          assignedTo: input.assignedTo,
          productInterest: input.productInterest,
          expectedValue: input.expectedValue?.toString(),
          expectedClosingDate: input.expectedClosingDate,
          addressLine1: input.addressLine1,
          city: input.city,
          state: input.state,
          country: input.country,
          gstNumber: input.gstNumber || undefined,
          panNumber: input.panNumber || undefined,
          district: input.district,
          postalCode: input.postalCode || undefined,
          countryId: input.countryId,
          stateId: input.stateId,
          districtId: input.districtId,
          latitude: input.latitude?.toFixed(7),
          longitude: input.longitude?.toFixed(7),
          formattedAddress: input.formattedAddress,
          placeId: input.placeId,
          remarks: input.remarks,
          createdBy,
        })
        .returning();

      if (!lead) throw new Error('Failed to create lead');
      return lead;
    } catch (error) {
      throw conflictFromLeadNumberViolation(error, leadNumber);
    }
  });

  // After the transaction commits, never inside it: the scorer reads through its
  // own connection and would not see an uncommitted row.
  refreshPredictionInBackground(tenantId, 'LEAD', created.id);

  return created;
}

export async function updateLead(tenantId: string, id: string, input: UpdateLeadInput, updatedBy: string) {
  const existing = await getLeadById(tenantId, id);
  await assertLeadMastersBelongToTenant(tenantId, input);

  // Only re-check when email/mobile are actually changing — editing
  // unrelated fields must never flag a lead as a duplicate of itself, and
  // re-checking values that didn't change would do exactly that.
  const emailChanged = input.email !== undefined && input.email !== existing.email;
  const mobileChanged = input.mobile !== undefined && input.mobile !== existing.mobile;
  if (!input.confirmDuplicate && (emailChanged || mobileChanged)) {
    const duplicate = await findDuplicateLead(tenantId, input.email || undefined, input.mobile || undefined, id);
    if (duplicate) {
      throw new ConflictError(`Possible duplicate: an existing lead "${duplicate.leadName}" (${duplicate.leadNumber}) has a matching email or mobile`);
    }
  }

  // Item 12: changing the customer must not silently keep a division that
  // belonged to the *previous* customer. If the customer actually changes
  // and the caller didn't also send a new division alongside it, the stale
  // one is cleared rather than trusted.
  const customerChanged = input.customerId !== undefined && input.customerId !== existing.customerId;
  const effectiveCustomerId = input.customerId !== undefined ? input.customerId : (existing.customerId ?? undefined);
  const effectiveDivisionId = customerChanged
    ? input.divisionId
    : input.divisionId !== undefined
      ? input.divisionId
      : (existing.divisionId ?? undefined);
  await assertDivisionSelection(tenantId, effectiveCustomerId, effectiveDivisionId);
  const clearStaleDivision = customerChanged && input.divisionId === undefined ? { divisionId: null } : {};

  // A blank string means "leave it alone", same convention as every other
  // optional text field here — it never clears an existing lead number.
  // Destructured out of `...input` below so an empty string can't slip
  // through and blank the column.
  const { leadNumber: rawLeadNumber, ...inputWithoutLeadNumber } = input;
  const leadNumber = rawLeadNumber?.trim() || undefined;

  let updated;
  try {
    [updated] = await db
      .update(leads)
      .set({
        ...inputWithoutLeadNumber,
        ...(leadNumber ? { leadNumber } : {}),
        ...clearStaleDivision,
        expectedValue: input.expectedValue !== undefined ? input.expectedValue.toString() : undefined,
        latitude: input.latitude !== undefined ? input.latitude.toFixed(7) : undefined,
        longitude: input.longitude !== undefined ? input.longitude.toFixed(7) : undefined,
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId)))
      .returning();
  } catch (error) {
    throw conflictFromLeadNumberViolation(error, leadNumber ?? existing.leadNumber);
  }

  // Fire-and-forget: an edit changes the inputs a score is built from, so the
  // stored prediction is refreshed without the caller waiting for it. A failure
  // here can never fail the edit.
  refreshPredictionInBackground(tenantId, 'LEAD', id);

  return { before: existing, after: updated! };
}

/**
 * The bulk-action bar (Assign Owner / Change Status / Change Priority) —
 * applies the same `updateLead` a single-lead edit already goes through, one
 * id at a time, so per-lead validation (division-belongs-to-customer,
 * masters-belong-to-tenant) is never bypassed for a bulk request. A failure
 * on one id does not abort the rest; the caller gets a per-id report.
 */
export async function bulkUpdateLeads(tenantId: string, ids: string[], patch: UpdateLeadInput, updatedBy: string) {
  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        const { after } = await updateLead(tenantId, id, patch, updatedBy);
        return { id, success: true as const, lead: after };
      } catch (err) {
        return { id, success: false as const, message: err instanceof Error ? err.message : 'Update failed' };
      }
    }),
  );
  return { updated: results.filter((r) => r.success).length, failed: results.filter((r) => !r.success).length, results };
}

export async function deleteLead(tenantId: string, id: string, deletedBy: string) {
  const existing = await getLeadById(tenantId, id);
  await db
    .update(leads)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId)));
  return existing;
}

export async function assignLead(tenantId: string, id: string, assignedTo: string, updatedBy: string) {
  const existing = await getLeadById(tenantId, id);
  const [updated] = await db
    .update(leads)
    .set({ assignedTo, updatedBy, updatedAt: new Date() })
    .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function qualifyLead(tenantId: string, id: string, qualificationNotes: string | undefined, updatedBy: string) {
  const existing = await getLeadById(tenantId, id);
  const qualifiedStatus = await resolveStatusByBehaviour(tenantId, 'QUALIFIED');
  const qualifiedStage = await resolveStageByBehaviour(tenantId, 'QUALIFIED');
  const [updated] = await db
    .update(leads)
    .set({
      leadStatusId: qualifiedStatus.id,
      leadStageId: qualifiedStage?.id ?? existing.leadStageId,
      qualificationNotes,
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function convertLead(
  tenantId: string,
  id: string,
  convertedValue: number | undefined,
  convertedNotes: string | undefined,
  convertedBy: string,
) {
  const existing = await getLeadById(tenantId, id);
  const convertedStatus = await resolveStatusByBehaviour(tenantId, 'CONVERTED');
  const convertedStage = await resolveStageByBehaviour(tenantId, 'CONVERTED');
  const [updated] = await db
    .update(leads)
    .set({
      leadStatusId: convertedStatus.id,
      leadStageId: convertedStage?.id ?? existing.leadStageId,
      convertedAt: new Date(),
      convertedBy,
      convertedValue: convertedValue !== undefined ? convertedValue.toString() : undefined,
      convertedNotes,
      updatedBy: convertedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function markLeadLost(
  tenantId: string,
  id: string,
  input: { lostReasonId?: string; lostReason?: string },
  updatedBy: string,
) {
  const existing = await getLeadById(tenantId, id);
  const lostStatus = await resolveStatusByBehaviour(tenantId, 'LOST');
  const lostStage = await resolveStageByBehaviour(tenantId, 'LOST');
  const [updated] = await db
    .update(leads)
    .set({
      leadStatusId: lostStatus.id,
      leadStageId: lostStage?.id ?? existing.leadStageId,
      lostReasonId: input.lostReasonId,
      lostReason: input.lostReason,
      lostAt: new Date(),
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(leads.id, id), eq(leads.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}
