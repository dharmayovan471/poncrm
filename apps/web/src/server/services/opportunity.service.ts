import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type {
  ConvertLeadToOpportunityInput,
  CopyOpportunityInput,
  CreateOpportunityInput,
  MoveOpportunityStageInput,
  OpportunityListQuery,
  PipelineQuery,
  ReopenOpportunityInput,
  UpdateOpportunityInput,
} from '@pon/shared';
import {
  attachments,
  contacts,
  customers,
  db,
  industries,
  leadActivities,
  leadDocuments,
  leadFollowUps,
  leadNotes,
  leadStages,
  leadTemperatures,
  leads,
  lostReasons,
  opportunities,
  opportunityStageHistory,
  productRequirementAnswers,
  productRequirements,
  users,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import type { DbLike } from './number-series.service';
import { refreshPredictionInBackground } from './ai/prediction.service';
import { assertDivisionSelection, getDivisionCode } from './customer-division.service';
import { resolveDefaultStage, resolveStageByBehaviour, resolveStatusByBehaviour } from './crm-resolver.service';
import { requirementMatchesSearch } from './crm-search.service';

const MONEY = 2;
const round2 = (v: number) => Math.round(v * 100) / 100;

function notDeleted() {
  return isNull(opportunities.deletedAt);
}

/**
 * Powers both the live "is this number taken?" check and the create/update
 * duplicate guard. `excludeId` lets an edit check against every *other*
 * opportunity. Takes an optional connection so the copy-suffix allocator can
 * probe candidates against the same transaction it will insert into.
 */
export async function findOpportunityByNumber(tenantId: string, opportunityNumber: string, excludeId?: string, conn: DbLike = db) {
  const conditions = [eq(opportunities.tenantId, tenantId), notDeleted(), eq(opportunities.opportunityNumber, opportunityNumber)];
  if (excludeId) conditions.push(sql`${opportunities.id} != ${excludeId}`);
  return conn.query.opportunities.findFirst({ where: and(...conditions) });
}

/** Distinguishes the opportunity-number unique-violation from any other so the message names the actual conflicting field, and closes the race a pre-check alone cannot. */
function conflictFromOpportunityNumberViolation(error: unknown, opportunityNumber: string): unknown {
  for (let cur: unknown = error, d = 0; cur && d < 5; d += 1) {
    const c = cur as { code?: string; constraint?: string };
    if (c.code === '23505' && c.constraint === 'opportunities_tenant_number_idx') {
      return new ConflictError(`Opportunity number "${opportunityNumber}" is already in use`);
    }
    cur = (cur as { cause?: unknown }).cause;
  }
  return error;
}

/** The tenant's stage row, or a clear refusal. Never trusts the id blindly. */
async function requireStage(tenantId: string, stageId: string) {
  const [stage] = await db
    .select()
    .from(leadStages)
    .where(and(eq(leadStages.id, stageId), eq(leadStages.tenantId, tenantId), isNull(leadStages.deletedAt)))
    .limit(1);
  if (!stage) throw new ConflictError('That pipeline stage does not exist');
  return stage;
}

/** Rejects related ids that belong to another tenant. */
async function assertRelationsBelongToTenant(tenantId: string, input: Partial<CreateOpportunityInput>) {
  if (input.customerId) {
    const [row] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, tenantId), isNull(customers.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError('That customer does not exist');
  }
  if (input.contactId) {
    const [row] = await db
      .select({ id: contacts.id, customerId: contacts.customerId })
      .from(contacts)
      .where(and(eq(contacts.id, input.contactId), eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError('That contact does not exist');
    // A contact from a different account would show the wrong person on the deal.
    if (input.customerId && row.customerId !== input.customerId) {
      throw new ConflictError('That contact belongs to a different customer');
    }
  }
  if (input.assignedTo) {
    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, input.assignedTo), eq(users.tenantId, tenantId), isNull(users.deletedAt)))
      .limit(1);
    if (!row) throw new NotFoundError('User');
  }
  // The two tenant-scoped masters that arrived with the Lead field set — an
  // unchecked id here would let one tenant reference another's row.
  if (input.industryId) {
    const [row] = await db
      .select({ id: industries.id })
      .from(industries)
      .where(and(eq(industries.id, input.industryId), eq(industries.tenantId, tenantId), isNull(industries.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError('That industry does not exist');
  }
  if (input.temperatureId) {
    const [row] = await db
      .select({ id: leadTemperatures.id })
      .from(leadTemperatures)
      .where(and(eq(leadTemperatures.id, input.temperatureId), eq(leadTemperatures.tenantId, tenantId), isNull(leadTemperatures.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError('That temperature does not exist');
  }
}

/** Every column the list and board need, resolved server-side. */
const opportunitySelect = {
  opportunity: opportunities,
  stageName: leadStages.name,
  stageColour: leadStages.colour,
  stageBehaviour: leadStages.behaviour,
  stageOrder: leadStages.sortOrder,
  customerName: customers.customerName,
  contactName: contacts.contactName,
  ownerFirstName: users.firstName,
  ownerLastName: users.lastName,
  // The enquiry this deal was converted from. `leadId` alone is an opaque uuid —
  // resolving the number and name here is what makes the deal traceable back to
  // its lead on screen without a second request.
  leadNumber: leads.leadNumber,
  leadName: leads.leadName,
};

/**
 * The board, list and detail all need the same joins, so they share one
 * builder rather than three copies that drift.
 */
function selectOpportunities() {
  return db
    .select(opportunitySelect)
    .from(opportunities)
    .innerJoin(leadStages, eq(leadStages.id, opportunities.stageId))
    .leftJoin(customers, eq(customers.id, opportunities.customerId))
    .leftJoin(contacts, eq(contacts.id, opportunities.contactId))
    .leftJoin(users, eq(users.id, opportunities.assignedTo))
    // Left, not inner: a deal raised directly has no originating lead.
    .leftJoin(leads, eq(leads.id, opportunities.leadId));
}

/**
 * Flattens the joined shape into the flat row the API returns, keeping the
 * opportunity's own column types rather than widening them to `unknown`.
 */
type OpportunityRow = typeof opportunities.$inferSelect;
function flatten<T extends { opportunity: OpportunityRow }>(rows: T[]): Array<OpportunityRow & Omit<T, 'opportunity'>> {
  return rows.map(({ opportunity, ...joined }) => ({ ...opportunity, ...(joined as Omit<T, 'opportunity'>) }));
}

function buildConditions(tenantId: string, query: Partial<OpportunityListQuery>): SQL[] {
  const conditions: SQL[] = [eq(opportunities.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(
        ilike(opportunities.opportunityName, `%${query.search}%`),
        ilike(opportunities.opportunityNumber, `%${query.search}%`),
        // MPN / model / description live on the requirement lines, not here.
        requirementMatchesSearch(opportunities.id, 'opportunity_id', query.search),
      )!,
    );
  }
  if (query.stageId) conditions.push(eq(opportunities.stageId, query.stageId));
  if (query.customerId) conditions.push(eq(opportunities.customerId, query.customerId));
  if (query.divisionId) conditions.push(eq(opportunities.divisionId, query.divisionId));
  if (query.customerCategory) conditions.push(eq(opportunities.customerCategory, query.customerCategory));
  if (query.assignedTo) conditions.push(eq(opportunities.assignedTo, query.assignedTo));
  if (query.salesTeamId) conditions.push(eq(opportunities.salesTeamId, query.salesTeamId));
  if (query.territoryId) conditions.push(eq(opportunities.territoryId, query.territoryId));
  if (query.closingFrom) conditions.push(gte(opportunities.expectedClosingDate, query.closingFrom));
  if (query.closingTo) conditions.push(lte(opportunities.expectedClosingDate, query.closingTo));
  if (query.behaviour) {
    conditions.push(
      sql`exists (select 1 from lead_stages s where s.id = ${opportunities.stageId} and s.behaviour = ${query.behaviour})`,
    );
  }
  // Open means "not in a terminal stage" — by meaning, not by stage name.
  if (query.openOnly) {
    conditions.push(
      sql`not exists (
        select 1 from lead_stages s
        where s.id = ${opportunities.stageId} and s.behaviour in ('CONVERTED', 'LOST')
      )`,
    );
  }
  return conditions;
}

export async function listOpportunities(tenantId: string, query: OpportunityListQuery) {
  const where = and(...buildConditions(tenantId, query));

  const sortColumn = {
    opportunityName: opportunities.opportunityName,
    expectedValue: opportunities.expectedValue,
    expectedClosingDate: opportunities.expectedClosingDate,
    createdAt: opportunities.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [rows, totalRows] = await Promise.all([
    selectOpportunities()
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(opportunities).where(where),
  ]);

  const items = flatten(rows);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getOpportunityById(tenantId: string, id: string) {
  const rows = await selectOpportunities()
    .where(and(eq(opportunities.id, id), eq(opportunities.tenantId, tenantId), notDeleted()))
    .limit(1);

  const row = flatten(rows)[0];
  if (!row) throw new NotFoundError('Opportunity');

  const history = await db
    .select({
      id: opportunityStageHistory.id,
      fromStageId: opportunityStageHistory.fromStageId,
      toStageId: opportunityStageHistory.toStageId,
      probabilityPercent: opportunityStageHistory.probabilityPercent,
      expectedValue: opportunityStageHistory.expectedValue,
      daysInPreviousStage: opportunityStageHistory.daysInPreviousStage,
      comments: opportunityStageHistory.comments,
      movedAt: opportunityStageHistory.movedAt,
      toStageName: leadStages.name,
    })
    .from(opportunityStageHistory)
    .innerJoin(leadStages, eq(leadStages.id, opportunityStageHistory.toStageId))
    .where(and(eq(opportunityStageHistory.opportunityId, id), eq(opportunityStageHistory.tenantId, tenantId)))
    .orderBy(asc(opportunityStageHistory.movedAt));

  return { ...row, stageHistory: history };
}

/**
 * The Lead-derived half of an opportunity, shaped for insert/update.
 *
 * Kept in one place so a deal raised directly and a deal converted from a lead
 * persist exactly the same set — the two paths cannot drift apart by someone
 * remembering to add a column to one of them. Empty strings become null so a
 * cleared field reads as "not set" rather than as an empty value.
 */
function leadFieldValues(input: Partial<CreateOpportunityInput>) {
  const text = (value: string | undefined) => (value === undefined ? undefined : value.trim() || null);
  const money = (value: number | undefined) => (value === undefined ? undefined : value.toString());

  return {
    companyName: text(input.companyName),
    contactPerson: text(input.contactPerson),
    email: text(input.email),
    mobile: text(input.mobile),
    alternateMobile: text(input.alternateMobile),

    industryId: input.industryId,
    temperatureId: input.temperatureId,
    campaignId: input.campaignId,
    productInterest: text(input.productInterest),

    addressLine1: text(input.addressLine1),
    city: text(input.city),
    district: text(input.district),
    state: text(input.state),
    country: text(input.country),
    postalCode: text(input.postalCode),
    countryId: input.countryId,
    stateId: input.stateId,
    districtId: input.districtId,
    latitude: money(input.latitude),
    longitude: money(input.longitude),
    formattedAddress: text(input.formattedAddress),
    placeId: text(input.placeId),

    gstNumber: text(input.gstNumber),
    panNumber: text(input.panNumber),
    qualificationNotes: text(input.qualificationNotes),
  };
}

export async function createOpportunity(tenantId: string, input: CreateOpportunityInput, createdBy: string) {
  await assertRelationsBelongToTenant(tenantId, input);
  await assertDivisionSelection(tenantId, input.customerId, input.divisionId);

  const stage = input.stageId ? await requireStage(tenantId, input.stageId) : await resolveDefaultStage(tenantId);
  if (!stage) throw new ConflictError('No pipeline stage is configured. Add one under CRM Setup first.');

  // The stage supplies the probability unless the deal overrides it.
  const probability = input.probabilityPercent ?? Number(stage.probabilityPercent);

  // Looked up before the number is allocated so a configured
  // "Include Customer Code"/"Include Division Code" pattern has them ready —
  // an Opportunity with no customer/division yet simply omits that segment
  // (assemble() drops empty parts).
  const customerCode = input.customerId
    ? (await db.query.customers.findFirst({ where: eq(customers.id, input.customerId), columns: { customerCode: true } }))?.customerCode
    : undefined;
  const divisionCode = await getDivisionCode(tenantId, input.divisionId);

  const created = await db.transaction(async (tx) => {
    const opportunityNumber =
      input.opportunityNumber?.trim() || (await allocateDocumentNumber(tx, tenantId, 'OPPORTUNITY', { customerCode, divisionCode }));

    let opportunity;
    try {
      [opportunity] = await tx
        .insert(opportunities)
        .values({
          tenantId,
          opportunityNumber,
          opportunityName: input.opportunityName,
          leadId: input.leadId,
          customerId: input.customerId,
          customerCategory: input.customerCategory,
          divisionId: input.divisionId,
          contactId: input.contactId,
          stageId: stage.id,
          probabilityPercent: probability.toFixed(MONEY),
          expectedValue: input.expectedValue.toFixed(MONEY),
          expectedClosingDate: input.expectedClosingDate,
          assignedTo: input.assignedTo,
          salesTeamId: input.salesTeamId,
          territoryId: input.territoryId,
          sourceId: input.sourceId,
          remarks: input.remarks,
          ...leadFieldValues(input),
          createdBy,
        })
        .returning();
    } catch (error) {
      throw conflictFromOpportunityNumberViolation(error, opportunityNumber);
    }

    if (!opportunity) throw new Error('Failed to create opportunity');

    // The opening row of the trail: the deal entered the pipeline here.
    await tx.insert(opportunityStageHistory).values({
      tenantId,
      opportunityId: opportunity.id,
      fromStageId: null,
      toStageId: stage.id,
      probabilityPercent: probability.toFixed(MONEY),
      expectedValue: input.expectedValue.toFixed(MONEY),
      movedBy: createdBy,
    });

    return opportunity;
  });

  // Outside the transaction: the scorer reads on its own connection.
  refreshPredictionInBackground(tenantId, 'OPPORTUNITY', created.id);

  return created;
}

export async function updateOpportunity(tenantId: string, id: string, input: UpdateOpportunityInput, updatedBy: string) {
  const existing = await getOpportunityById(tenantId, id);
  await assertRelationsBelongToTenant(tenantId, input);

  // Item 12: changing the customer must not silently keep a division that
  // belonged to the *previous* customer — same rule Lead's update enforces.
  const customerChanged = input.customerId !== undefined && input.customerId !== existing.customerId;
  const effectiveCustomerId = input.customerId !== undefined ? input.customerId : (existing.customerId ?? undefined);
  const effectiveDivisionId = customerChanged
    ? input.divisionId
    : input.divisionId !== undefined
      ? input.divisionId
      : (existing.divisionId ?? undefined);
  await assertDivisionSelection(tenantId, effectiveCustomerId, effectiveDivisionId);
  const clearStaleDivision = customerChanged && input.divisionId === undefined ? { divisionId: null } : {};

  const { expectedValue, probabilityPercent, opportunityNumber: rawOpportunityNumber, ...rest } = input;
  // A blank string means "leave it alone" — same convention as Lead's own
  // update — so it can never slip through and blank the column.
  const opportunityNumber = rawOpportunityNumber?.trim() || undefined;

  let updated;
  try {
    [updated] = await db
      .update(opportunities)
      .set({
        ...rest,
        ...(opportunityNumber ? { opportunityNumber } : {}),
        // Overlaid after `rest` so the lead-derived fields go through exactly the
        // same shaping as create — notably lat/long, which are numbers on the
        // wire and `numeric` (string) in the column.
        ...leadFieldValues(input),
        ...clearStaleDivision,
        ...(expectedValue === undefined ? {} : { expectedValue: expectedValue.toFixed(MONEY) }),
        ...(probabilityPercent === undefined ? {} : { probabilityPercent: probabilityPercent.toFixed(MONEY) }),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(opportunities.id, id), eq(opportunities.tenantId, tenantId)))
      .returning();
  } catch (error) {
    throw conflictFromOpportunityNumberViolation(error, opportunityNumber ?? existing.opportunityNumber);
  }

  refreshPredictionInBackground(tenantId, 'OPPORTUNITY', id);

  return { before: existing, after: updated! };
}

/**
 * Moves a deal to another stage, recording the movement.
 *
 * Every move is appended to the history with the probability and value at that
 * moment, plus how long the deal sat in the stage it just left — which is what
 * makes the sales-cycle and time-in-stage reports possible at all.
 */
export async function moveOpportunityStage(
  tenantId: string,
  id: string,
  input: MoveOpportunityStageInput,
  movedBy: string,
) {
  const existing = await getOpportunityById(tenantId, id);
  const targetStage = await requireStage(tenantId, input.stageId);

  const currentStageId = existing['stageId'] as string;
  if (currentStageId === targetStage.id) {
    throw new ConflictError('The opportunity is already in that stage');
  }

  // A closed deal is finished. Reopening it would silently rewrite won/lost
  // figures that have already been reported.
  const currentBehaviour = existing['stageBehaviour'] as string;
  if (currentBehaviour === 'CONVERTED' || currentBehaviour === 'LOST') {
    throw new ConflictError('This opportunity is already closed and cannot be moved to another stage');
  }

  if (targetStage.behaviour === 'LOST' && !input.lostReasonId) {
    throw new ConflictError('A lost reason is required when closing an opportunity as lost');
  }
  if (input.lostReasonId) {
    const [reason] = await db
      .select({ id: lostReasons.id })
      .from(lostReasons)
      .where(and(eq(lostReasons.id, input.lostReasonId), eq(lostReasons.tenantId, tenantId), isNull(lostReasons.deletedAt)))
      .limit(1);
    if (!reason) throw new ConflictError('That lost reason does not exist');
  }

  const probability = input.probabilityPercent ?? Number(targetStage.probabilityPercent);
  const expectedValue = Number(existing['expectedValue']);
  const isWon = targetStage.behaviour === 'CONVERTED';
  const isLost = targetStage.behaviour === 'LOST';

  // How long it sat where it was, from the last movement.
  const [lastMove] = await db
    .select({ movedAt: opportunityStageHistory.movedAt })
    .from(opportunityStageHistory)
    .where(and(eq(opportunityStageHistory.opportunityId, id), eq(opportunityStageHistory.tenantId, tenantId)))
    .orderBy(desc(opportunityStageHistory.movedAt))
    .limit(1);

  const daysInPreviousStage = lastMove
    ? Math.max(0, Math.floor((Date.now() - new Date(lastMove.movedAt).getTime()) / 86_400_000))
    : null;

  /**
   * Closing a deal settles the lead it came from.
   *
   * Without this the loop never closes: a campaign generates a lead, the lead
   * becomes an opportunity, the opportunity is won — and the campaign still
   * reports zero revenue and -100% ROI, because campaign revenue is summed from
   * the lead's converted value. The won figure is the real sale, so it wins over
   * anything a manual conversion had guessed earlier.
   *
   * Resolved before the transaction opens, because these are reads and the
   * resolver works against the pooled connection rather than the tx.
   */
  const originLeadId = existing['leadId'] as string | null;
  const settlement = originLeadId
    ? {
        status: await resolveStatusByBehaviour(tenantId, isWon ? 'CONVERTED' : 'LOST'),
        stage: await resolveStageByBehaviour(tenantId, isWon ? 'CONVERTED' : 'LOST'),
      }
    : null;

  const result = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(opportunities)
      .set({
        stageId: targetStage.id,
        probabilityPercent: probability.toFixed(MONEY),
        wonAt: isWon ? new Date() : null,
        lostAt: isLost ? new Date() : null,
        lostReasonId: isLost ? input.lostReasonId : null,
        // A win banks the value actually closed, defaulting to what was expected.
        closedValue: isWon
          ? (input.closedValue ?? expectedValue).toFixed(MONEY)
          : isLost
            ? '0.00'
            : null,
        updatedBy: movedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(opportunities.id, id), eq(opportunities.tenantId, tenantId)))
      .returning();

    await tx.insert(opportunityStageHistory).values({
      tenantId,
      opportunityId: id,
      fromStageId: currentStageId,
      toStageId: targetStage.id,
      probabilityPercent: probability.toFixed(MONEY),
      expectedValue: expectedValue.toFixed(MONEY),
      daysInPreviousStage,
      comments: input.comments,
      movedBy,
    });

    // Only a close settles the lead; an ordinary stage move leaves it alone.
    if (settlement && (isWon || isLost)) {
      await tx
        .update(leads)
        .set({
          leadStatusId: settlement.status.id,
          leadStageId: settlement.stage?.id ?? undefined,
          ...(isWon
            ? {
                convertedAt: new Date(),
                convertedBy: movedBy,
                convertedValue: updated!.closedValue ?? undefined,
              }
            : { lostReasonId: input.lostReasonId }),
          updatedBy: movedBy,
          updatedAt: new Date(),
        })
        .where(and(eq(leads.id, originLeadId!), eq(leads.tenantId, tenantId)));
    }

    return { before: existing, after: updated!, daysInPreviousStage, settledLeadId: settlement ? originLeadId : null };
  });

  // A stage move changes the strongest signal a deal has, so re-score it once the
  // transaction has committed. If the move settled the origin lead, that lead's
  // prediction is now stale too. Both are fire-and-forget.
  refreshPredictionInBackground(tenantId, 'OPPORTUNITY', id);
  if (result.settledLeadId) refreshPredictionInBackground(tenantId, 'LEAD', result.settledLeadId);

  return result;
}

/**
 * Re-opens a closed enquiry for the SAME customer.
 *
 * This is the deliberate, audited exception to `moveOpportunityStage`'s
 * "a closed deal cannot be moved" rule: a customer coming back for more of
 * what they already bought is a continuation of that enquiry, not a new one.
 * Nothing is deleted or rewritten — the requirement lines, follow-ups, stage
 * history and every Sale Order already raised against this deal stay exactly
 * as they are, and further orders simply attach alongside them.
 */
export async function reopenOpportunity(tenantId: string, id: string, input: ReopenOpportunityInput, userId: string) {
  const existing = await getOpportunityById(tenantId, id);

  const currentBehaviour = existing['stageBehaviour'] as string;
  if (currentBehaviour !== 'CONVERTED' && currentBehaviour !== 'LOST') {
    throw new ConflictError('This opportunity is still open — there is nothing to re-open');
  }

  const targetStage = input.stageId ? await requireStage(tenantId, input.stageId) : await resolveDefaultStage(tenantId);
  if (!targetStage) throw new ConflictError('No pipeline stage is configured. Add one under CRM Setup first.');
  if (targetStage.behaviour === 'CONVERTED' || targetStage.behaviour === 'LOST') {
    throw new ConflictError('Re-open the deal into an open stage, not another closed one');
  }

  const currentStageId = existing['stageId'] as string;
  const expectedValue = input.expectedValue ?? Number(existing['expectedValue']);
  const previousClose = existing['wonAt']
    ? `won ${new Date(existing['wonAt'] as Date).toISOString().slice(0, 10)} at ${existing['closedValue'] ?? '0.00'}`
    : existing['lostAt']
      ? `lost ${new Date(existing['lostAt'] as Date).toISOString().slice(0, 10)}`
      : 'previously closed';

  const result = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(opportunities)
      .set({
        stageId: targetStage.id,
        probabilityPercent: Number(targetStage.probabilityPercent).toFixed(MONEY),
        expectedValue: expectedValue.toFixed(MONEY),
        ...(input.expectedClosingDate ? { expectedClosingDate: input.expectedClosingDate } : {}),
        // The deal is open again, so the closed markers no longer describe it.
        // The figures they held are preserved in the history row written below.
        wonAt: null,
        lostAt: null,
        lostReasonId: null,
        closedValue: null,
        reopenedAt: new Date(),
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(opportunities.id, id), eq(opportunities.tenantId, tenantId)))
      .returning();

    await tx.insert(opportunityStageHistory).values({
      tenantId,
      opportunityId: id,
      fromStageId: currentStageId,
      toStageId: targetStage.id,
      probabilityPercent: Number(targetStage.probabilityPercent).toFixed(MONEY),
      expectedValue: expectedValue.toFixed(MONEY),
      comments: `Re-opened (${previousClose}): ${input.reason}`,
      movedBy: userId,
    });

    return { before: existing, after: updated! };
  });

  refreshPredictionInBackground(tenantId, 'OPPORTUNITY', id);
  return result;
}

/**
 * Copies an enquiry's requirements to a DIFFERENT customer.
 *
 * The source deal is opened read-only and never written to: this creates a
 * new opportunity with its own number, carrying the requirement lines (and,
 * by default, their answered questionnaires) across so the same specification
 * doesn't have to be re-keyed. Deliberately NOT copied: the originating lead
 * (it belongs to the source deal, and one lead may only ever produce one
 * opportunity), feasibility verdicts (they were reached for a different
 * customer's answers), and attachments (those are the source customer's own
 * documents — duplicating the files silently would be worse than leaving them).
 */
export async function copyOpportunityToCustomer(tenantId: string, id: string, input: CopyOpportunityInput, userId: string) {
  const source = await getOpportunityById(tenantId, id);

  await assertRelationsBelongToTenant(tenantId, { customerId: input.customerId, contactId: input.contactId, assignedTo: input.assignedTo });
  await assertDivisionSelection(tenantId, input.customerId, input.divisionId);

  const stage = await resolveDefaultStage(tenantId);
  if (!stage) throw new ConflictError('No pipeline stage is configured. Add one under CRM Setup first.');

  const [customer] = await db
    .select({ customerCode: customers.customerCode })
    .from(customers)
    .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, tenantId)))
    .limit(1);
  const divisionCode = await getDivisionCode(tenantId, input.divisionId);

  const sourceLines = await db
    .select()
    .from(productRequirements)
    .where(and(eq(productRequirements.opportunityId, id), eq(productRequirements.tenantId, tenantId), isNull(productRequirements.deletedAt)));

  const expectedValue = Number(source['expectedValue']);

  const created = await db.transaction(async (tx) => {
    const opportunityNumber = await allocateDocumentNumber(tx, tenantId, 'OPPORTUNITY', {
      customerCode: customer?.customerCode,
      divisionCode,
    });

    const [copy] = await tx
      .insert(opportunities)
      .values({
        tenantId,
        opportunityNumber,
        opportunityName: input.opportunityName ?? (source['opportunityName'] as string),
        customerId: input.customerId,
        divisionId: input.divisionId,
        contactId: input.contactId,
        stageId: stage.id,
        probabilityPercent: Number(stage.probabilityPercent).toFixed(MONEY),
        expectedValue: expectedValue.toFixed(MONEY),
        expectedClosingDate: input.expectedClosingDate ?? undefined,
        assignedTo: input.assignedTo ?? (source['assignedTo'] as string | null) ?? undefined,
        salesTeamId: (source['salesTeamId'] as string | null) ?? undefined,
        territoryId: (source['territoryId'] as string | null) ?? undefined,
        sourceId: (source['sourceId'] as string | null) ?? undefined,
        remarks: (source['remarks'] as string | null) ?? undefined,
        copiedFromOpportunityId: id,
        createdBy: userId,
      })
      .returning();
    if (!copy) throw new Error('Failed to copy opportunity');

    await tx.insert(opportunityStageHistory).values({
      tenantId,
      opportunityId: copy.id,
      fromStageId: null,
      toStageId: stage.id,
      probabilityPercent: Number(stage.probabilityPercent).toFixed(MONEY),
      expectedValue: expectedValue.toFixed(MONEY),
      comments: `Copied from ${source['opportunityNumber'] as string}`,
      movedBy: userId,
    });

    for (const line of sourceLines) {
      const [newLine] = await tx
        .insert(productRequirements)
        .values({
          tenantId,
          opportunityId: copy.id,
          productTypeId: line.productTypeId,
          productId: line.productId,
          quantity: line.quantity,
          estimatedUnitPrice: line.estimatedUnitPrice,
          uomId: line.uomId,
          description: line.description,
          requirementDate: line.requirementDate,
          remarks: line.remarks,
          // Re-assessed for the new customer rather than inherited as fact.
          feasibilityStatus: 'NOT_STARTED',
          feasibilityNotes: line.feasibilityNotes,
          createdBy: userId,
        })
        .returning();
      if (!newLine) continue;

      if (input.copyAnswers) {
        const answers = await tx
          .select()
          .from(productRequirementAnswers)
          .where(and(eq(productRequirementAnswers.productRequirementId, line.id), eq(productRequirementAnswers.tenantId, tenantId)));

        if (answers.length > 0) {
          await tx.insert(productRequirementAnswers).values(
            answers.map((answer) => ({
              tenantId,
              productRequirementId: newLine.id,
              questionId: answer.questionId,
              valueText: answer.valueText,
              valueNumber: answer.valueNumber,
              valueDate: answer.valueDate,
              valueTimestamp: answer.valueTimestamp,
              valueJson: answer.valueJson,
              createdBy: userId,
            })),
          );
        }
      }
    }

    return copy;
  });

  refreshPredictionInBackground(tenantId, 'OPPORTUNITY', created.id);
  return { source, copy: created, copiedLines: sourceLines.length };
}

/**
 * Base-26 "spreadsheet column" suffix: 1 → A, 26 → Z, 27 → AA, 28 → AB, ...
 * so an original's copies stay ordered and never collide before Z.
 */
function copySuffixLetters(n: number): string {
  let letters = '';
  let x = n;
  while (x > 0) {
    const remainder = (x - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    x = Math.floor((x - 1) / 26);
  }
  return letters;
}

/**
 * A copy of a copy still numbers off the one true original — walking the
 * provenance chain here means copying "SC/26-27/00002 A" produces
 * "SC/26-27/00002 B" as a sibling, never "SC/26-27/00002 A A".
 */
async function resolveCopyRoot(tenantId: string, source: { id: string; opportunityNumber: string; copiedFromOpportunityId: string | null }) {
  let current = source;
  for (let i = 0; i < 20 && current.copiedFromOpportunityId; i += 1) {
    const parent = await db.query.opportunities.findFirst({
      where: and(eq(opportunities.id, current.copiedFromOpportunityId), eq(opportunities.tenantId, tenantId), notDeleted()),
      columns: { id: true, opportunityNumber: true, copiedFromOpportunityId: true },
    });
    if (!parent) break;
    current = parent;
  }
  return current;
}

/**
 * Finds the next free "{base} {LETTER}" number without ever touching the
 * tenant's normal running sequence — a copy must not consume the next
 * plain number the way a brand-new opportunity would.
 */
async function allocateCopyNumber(tx: DbLike, tenantId: string, baseNumber: string): Promise<string> {
  for (let n = 1; n <= 500; n += 1) {
    const candidate = `${baseNumber} ${copySuffixLetters(n)}`;
    if (candidate.length > 30) {
      throw new ConflictError('The Opportunity Number is too long to generate another copy.');
    }
    const existing = await findOpportunityByNumber(tenantId, candidate, undefined, tx);
    if (!existing) return candidate;
  }
  throw new ConflictError('Too many copies of this Opportunity already exist.');
}

/**
 * Duplicates this opportunity in place for the same customer — distinct
 * from `copyOpportunityToCustomer`, which re-targets a different account
 * and gets a fresh running number. Here the copy keeps the original's whole
 * field set (this is the same enquiry, not a re-assessment for someone
 * else) but starts a fresh pipeline trail: new default stage, no won/lost/
 * closed state, its own stage history opening row.
 */
export async function duplicateOpportunity(tenantId: string, id: string, userId: string) {
  const source = await getOpportunityById(tenantId, id);

  const stage = await resolveDefaultStage(tenantId);
  if (!stage) throw new ConflictError('No pipeline stage is configured. Add one under CRM Setup first.');

  const root = await resolveCopyRoot(tenantId, source);

  const sourceLines = await db
    .select()
    .from(productRequirements)
    .where(and(eq(productRequirements.opportunityId, id), eq(productRequirements.tenantId, tenantId), isNull(productRequirements.deletedAt)));

  const expectedValue = Number(source.expectedValue);
  const probability = Number(stage.probabilityPercent);

  const created = await db.transaction(async (tx) => {
    const opportunityNumber = await allocateCopyNumber(tx, tenantId, root.opportunityNumber);

    let copy;
    try {
      [copy] = await tx
        .insert(opportunities)
        .values({
          tenantId,
          opportunityNumber,
          opportunityName: source.opportunityName,
          customerId: source.customerId,
          customerCategory: source.customerCategory,
          divisionId: source.divisionId,
          contactId: source.contactId,
          stageId: stage.id,
          probabilityPercent: probability.toFixed(MONEY),
          expectedValue: expectedValue.toFixed(MONEY),
          expectedClosingDate: source.expectedClosingDate,
          assignedTo: source.assignedTo,
          salesTeamId: source.salesTeamId,
          territoryId: source.territoryId,
          sourceId: source.sourceId,
          remarks: source.remarks,
          companyName: source.companyName,
          contactPerson: source.contactPerson,
          email: source.email,
          mobile: source.mobile,
          alternateMobile: source.alternateMobile,
          industryId: source.industryId,
          temperatureId: source.temperatureId,
          campaignId: source.campaignId,
          productInterest: source.productInterest,
          addressLine1: source.addressLine1,
          city: source.city,
          district: source.district,
          state: source.state,
          country: source.country,
          postalCode: source.postalCode,
          countryId: source.countryId,
          stateId: source.stateId,
          districtId: source.districtId,
          latitude: source.latitude,
          longitude: source.longitude,
          formattedAddress: source.formattedAddress,
          placeId: source.placeId,
          gstNumber: source.gstNumber,
          panNumber: source.panNumber,
          qualificationNotes: source.qualificationNotes,
          copiedFromOpportunityId: id,
          createdBy: userId,
        })
        .returning();
    } catch (error) {
      throw conflictFromOpportunityNumberViolation(error, opportunityNumber);
    }
    if (!copy) throw new Error('Failed to copy opportunity');

    await tx.insert(opportunityStageHistory).values({
      tenantId,
      opportunityId: copy.id,
      fromStageId: null,
      toStageId: stage.id,
      probabilityPercent: probability.toFixed(MONEY),
      expectedValue: expectedValue.toFixed(MONEY),
      comments: `Copied from ${source.opportunityNumber}`,
      movedBy: userId,
    });

    for (const line of sourceLines) {
      const [newLine] = await tx
        .insert(productRequirements)
        .values({
          tenantId,
          opportunityId: copy.id,
          productTypeId: line.productTypeId,
          productId: line.productId,
          quantity: line.quantity,
          estimatedUnitPrice: line.estimatedUnitPrice,
          uomId: line.uomId,
          description: line.description,
          requirementDate: line.requirementDate,
          remarks: line.remarks,
          // Same customer, same enquiry — unlike copying to a different
          // customer, the feasibility assessment still applies.
          feasibilityStatus: line.feasibilityStatus,
          feasibilityNotes: line.feasibilityNotes,
          createdBy: userId,
        })
        .returning();
      if (!newLine) continue;

      const answers = await tx
        .select()
        .from(productRequirementAnswers)
        .where(and(eq(productRequirementAnswers.productRequirementId, line.id), eq(productRequirementAnswers.tenantId, tenantId)));

      if (answers.length > 0) {
        await tx.insert(productRequirementAnswers).values(
          answers.map((answer) => ({
            tenantId,
            productRequirementId: newLine.id,
            questionId: answer.questionId,
            valueText: answer.valueText,
            valueNumber: answer.valueNumber,
            valueDate: answer.valueDate,
            valueTimestamp: answer.valueTimestamp,
            valueJson: answer.valueJson,
            createdBy: userId,
          })),
        );
      }
    }

    return copy;
  });

  refreshPredictionInBackground(tenantId, 'OPPORTUNITY', created.id);
  return { source, copy: created, copiedLines: sourceLines.length };
}

export async function deleteOpportunity(tenantId: string, id: string, deletedBy: string) {
  const existing = await getOpportunityById(tenantId, id);
  await db
    .update(opportunities)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(opportunities.id, id), eq(opportunities.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Pipeline board and metrics                                          */
/* ------------------------------------------------------------------ */

/**
 * The Kanban board: every stage, with its deals and column totals.
 *
 * Stages come from the master so empty columns still appear — a pipeline that
 * hides "Negotiation" because nothing is in it tells the wrong story.
 */
export async function getPipelineBoard(tenantId: string, query: PipelineQuery) {
  const stages = await db
    .select()
    .from(leadStages)
    .where(and(eq(leadStages.tenantId, tenantId), isNull(leadStages.deletedAt), eq(leadStages.isActive, true)))
    .orderBy(asc(leadStages.sortOrder));

  const conditions = buildConditions(tenantId, query);
  const where = and(...conditions);

  const rows = await selectOpportunities().where(where).orderBy(desc(opportunities.expectedValue));
  const all = flatten(rows);

  const columns = stages.map((stage) => {
    const deals = all.filter((d) => d['stageId'] === stage.id);
    const value = round2(deals.reduce((sum, d) => sum + Number(d['expectedValue']), 0));
    const weighted = round2(
      deals.reduce((sum, d) => sum + (Number(d['expectedValue']) * Number(d['probabilityPercent'])) / 100, 0),
    );
    return {
      stage,
      // Truncated for rendering, but the totals below cover every deal in the
      // column — a total that only counts the visible cards would mislead.
      deals: deals.slice(0, query.limitPerStage),
      totalCount: deals.length,
      totalValue: value.toFixed(MONEY),
      weightedValue: weighted.toFixed(MONEY),
    };
  });

  return { columns };
}

/** Pipeline metrics, all computed here rather than in the browser. */
export async function getPipelineMetrics(tenantId: string, query: PipelineQuery) {
  const rows = await selectOpportunities().where(and(...buildConditions(tenantId, query)));
  const all = flatten(rows);

  const open = all.filter((d) => d['stageBehaviour'] !== 'CONVERTED' && d['stageBehaviour'] !== 'LOST');
  const won = all.filter((d) => d['stageBehaviour'] === 'CONVERTED');
  const lost = all.filter((d) => d['stageBehaviour'] === 'LOST');

  const sum = (list: typeof all, key: 'expectedValue' | 'closedValue') =>
    round2(list.reduce((s, d) => s + Number(d[key] ?? 0), 0));

  const pipelineValue = sum(open, 'expectedValue');
  const weightedPipelineValue = round2(
    open.reduce((s, d) => s + (Number(d['expectedValue']) * Number(d['probabilityPercent'])) / 100, 0),
  );
  const wonValue = sum(won, 'closedValue');
  const lostValue = sum(lost, 'expectedValue');

  const decided = won.length + lost.length;

  // Average sales cycle: days from first entry to the winning move, over won
  // deals only — an open deal has no cycle length yet.
  const wonIds = won.map((d) => d['id'] as string);
  let averageSalesCycleDays: number | null = null;
  if (wonIds.length > 0) {
    // Grouped per deal (first entry to the winning move), then averaged across
    // deals — averaging the raw history rows would weight long pipelines twice.
    const perDeal = await db
      .select({
        days: sql<string>`extract(epoch from (max(${opportunityStageHistory.movedAt}) - min(${opportunityStageHistory.movedAt}))) / 86400`,
      })
      .from(opportunityStageHistory)
      .where(and(eq(opportunityStageHistory.tenantId, tenantId), inArray(opportunityStageHistory.opportunityId, wonIds)))
      .groupBy(opportunityStageHistory.opportunityId);

    averageSalesCycleDays =
      perDeal.length > 0 ? round2(perDeal.reduce((s, r) => s + Number(r.days), 0) / perDeal.length) : null;
  }

  return {
    totalOpportunities: all.length,
    openCount: open.length,
    wonCount: won.length,
    lostCount: lost.length,
    pipelineValue: pipelineValue.toFixed(MONEY),
    weightedPipelineValue: weightedPipelineValue.toFixed(MONEY),
    wonValue: wonValue.toFixed(MONEY),
    lostValue: lostValue.toFixed(MONEY),
    // Of the deals that reached a decision, how many were won.
    conversionRate: decided === 0 ? 0 : round2((won.length / decided) * 100),
    averageDealSize: won.length === 0 ? '0.00' : round2(wonValue / won.length).toFixed(MONEY),
    averageSalesCycleDays,
  };
}

/**
 * Promotes a lead into the pipeline.
 *
 * Idempotent by construction: the unique index on `lead_id` means one lead
 * yields one opportunity, so a double-click cannot create two deals.
 */
export async function convertLeadToOpportunity(
  tenantId: string,
  leadId: string,
  input: ConvertLeadToOpportunityInput,
  createdBy: string,
) {
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.tenantId, tenantId), isNull(leads.deletedAt)))
    .limit(1);
  if (!lead) throw new NotFoundError('Lead');

  const [already] = await db
    .select({ id: opportunities.id, opportunityNumber: opportunities.opportunityNumber })
    .from(opportunities)
    .where(and(eq(opportunities.tenantId, tenantId), eq(opportunities.leadId, leadId), notDeleted()))
    .limit(1);
  if (already) {
    throw new ConflictError(`This lead is already opportunity ${already.opportunityNumber}`);
  }

  // A deal needs an account to bill and ship against - converting without one
  // would create an opportunity nobody can actually close. `customerId` is
  // normally set on the lead itself once Create Customer has run; fall back
  // to the reverse FK in case an older row predates that link being written.
  if (!lead.customerId) {
    const [linkedCustomer] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.convertedFromLeadId, leadId), notDeleted()))
      .limit(1);
    if (!linkedCustomer) {
      throw new ConflictError('Customer is required before converting this Lead to an Opportunity.');
    }
    lead.customerId = linkedCustomer.id;
  }

  const undef = <T>(value: T | null | undefined): T | undefined => value ?? undefined;

  const opportunity = await createOpportunity(
    tenantId,
    {
      opportunityName: input.opportunityName || `${lead.companyName || lead.leadName} opportunity`,
      leadId,
      customerId: undef(lead.customerId),
      // Carried across from the lead; a lead created before this field
      // existed has no value to carry, so it defaults to New Customer rather
      // than leaving the new Opportunity without one (the field is required
      // going forward).
      customerCategory: lead.customerCategory ?? 'NEW_CUSTOMER',
      divisionId: undef(lead.divisionId),
      stageId: input.stageId,
      expectedValue: input.expectedValue ?? Number(lead.expectedValue ?? 0),
      expectedClosingDate: input.expectedClosingDate ?? undef(lead.expectedClosingDate),
      assignedTo: undef(lead.assignedTo),
      salesTeamId: undef(lead.salesTeamId),
      territoryId: undef(lead.territoryId),
      sourceId: undef(lead.leadSourceId),

      // The rest of the lead, carried across in full — the enquiry arrives
      // complete rather than losing its company, contact, address and notes
      // at the moment it becomes a deal.
      companyName: undef(lead.companyName),
      contactPerson: undef(lead.contactPerson),
      email: undef(lead.email),
      mobile: undef(lead.mobile),
      alternateMobile: undef(lead.alternateMobile),
      industryId: undef(lead.industryId),
      temperatureId: undef(lead.leadTemperatureId),
      campaignId: undef(lead.campaignId),
      productInterest: undef(lead.productInterest),
      addressLine1: undef(lead.addressLine1),
      city: undef(lead.city),
      district: undef(lead.district),
      state: undef(lead.state),
      country: undef(lead.country),
      postalCode: undef(lead.postalCode),
      countryId: undef(lead.countryId),
      stateId: undef(lead.stateId),
      districtId: undef(lead.districtId),
      latitude: lead.latitude === null ? undefined : Number(lead.latitude),
      longitude: lead.longitude === null ? undefined : Number(lead.longitude),
      formattedAddress: undef(lead.formattedAddress),
      placeId: undef(lead.placeId),
      gstNumber: undef(lead.gstNumber),
      panNumber: undef(lead.panNumber),
      qualificationNotes: undef(lead.qualificationNotes),
      remarks: undef(lead.remarks),
    },
    createdBy,
  );

  await copyRequirementsToOpportunity(tenantId, leadId, opportunity.id, createdBy);
  await carryLeadChildRecords(tenantId, leadId, opportunity.id, createdBy);

  return opportunity;
}

/**
 * The lead's remaining child records, carried onto the deal.
 *
 * - Pending follow-ups are re-pointed at the opportunity, so the next action
 *   doesn't get stranded on a lead nobody looks at again. Completed and
 *   cancelled ones stay put as the lead's own history.
 * - Attachment rows are duplicated to the opportunity, deliberately pointing
 *   at the SAME storage key: the file is one object in S3 and copying bytes to
 *   satisfy a UI link would be waste. Deleting either row therefore removes
 *   the shared file, which is why deletion is left to the user rather than
 *   being cascaded here.
 *
 * - Notes, activities, documents and contacts are copied onto the deal, so its
 *   own tabs open with the lead's history rather than empty. The lead keeps
 *   its copies and stays a complete record of what happened before conversion.
 */
async function carryLeadChildRecords(tenantId: string, leadId: string, opportunityId: string, userId: string) {
  await db
    .update(leadFollowUps)
    .set({ opportunityId, leadId: null, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(leadFollowUps.tenantId, tenantId), eq(leadFollowUps.leadId, leadId), eq(leadFollowUps.status, 'PENDING')));

  const [notes, activities, documents, leadContacts] = await Promise.all([
    db.select().from(leadNotes).where(and(eq(leadNotes.tenantId, tenantId), eq(leadNotes.leadId, leadId))),
    db.select().from(leadActivities).where(and(eq(leadActivities.tenantId, tenantId), eq(leadActivities.leadId, leadId))),
    db.select().from(leadDocuments).where(and(eq(leadDocuments.tenantId, tenantId), eq(leadDocuments.leadId, leadId))),
    db.select().from(contacts).where(and(eq(contacts.tenantId, tenantId), eq(contacts.leadId, leadId), isNull(contacts.deletedAt))),
  ]);

  if (notes.length > 0) {
    await db.insert(leadNotes).values(notes.map((n) => ({ tenantId, opportunityId, note: n.note, createdBy: n.createdBy })));
  }
  if (activities.length > 0) {
    await db.insert(leadActivities).values(
      activities.map((a) => ({
        tenantId,
        opportunityId,
        type: a.type,
        subject: a.subject,
        description: a.description,
        activityDate: a.activityDate,
        createdBy: a.createdBy,
      })),
    );
  }
  if (documents.length > 0) {
    await db.insert(leadDocuments).values(
      documents.map((d) => ({ tenantId, opportunityId, fileName: d.fileName, fileUrl: d.fileUrl, uploadedBy: d.uploadedBy })),
    );
  }
  if (leadContacts.length > 0) {
    await db.insert(contacts).values(
      leadContacts.map((c) => ({
        tenantId,
        opportunityId,
        contactName: c.contactName,
        designation: c.designation,
        department: c.department,
        contactRole: c.contactRole,
        email: c.email,
        mobile: c.mobile,
        alternateMobile: c.alternateMobile,
        whatsappNumber: c.whatsappNumber,
        preferredContactMethod: c.preferredContactMethod,
        birthday: c.birthday,
        isPrimary: c.isPrimary,
        isActive: c.isActive,
        notes: c.notes,
        createdBy: userId,
      })),
    );
  }

  const leadAttachments = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.tenantId, tenantId), eq(attachments.leadId, leadId), eq(attachments.scope, 'COMMON'), isNull(attachments.deletedAt)));

  if (leadAttachments.length > 0) {
    await db.insert(attachments).values(
      leadAttachments.map((file) => ({
        tenantId,
        scope: 'COMMON' as const,
        opportunityId,
        fileName: file.fileName,
        mimeType: file.mimeType,
        fileSizeBytes: file.fileSizeBytes,
        storageKey: file.storageKey,
        uploadedBy: userId,
      })),
    );
  }
}

/**
 * Carries a lead's requirement lines (and their answered questionnaires) onto
 * the deal it became. Copied rather than moved: the lead stays a complete
 * record of what was originally asked for, while the deal gets the lines it
 * needs to be quoted from — without them its Products tab opened empty.
 */
async function copyRequirementsToOpportunity(tenantId: string, leadId: string, opportunityId: string, userId: string) {
  const lines = await db
    .select()
    .from(productRequirements)
    .where(and(eq(productRequirements.leadId, leadId), eq(productRequirements.tenantId, tenantId), isNull(productRequirements.deletedAt)));
  if (lines.length === 0) return;

  await db.transaction(async (tx) => {
    for (const line of lines) {
      const [copy] = await tx
        .insert(productRequirements)
        .values({
          tenantId,
          opportunityId,
          productTypeId: line.productTypeId,
          productId: line.productId,
          quantity: line.quantity,
          estimatedUnitPrice: line.estimatedUnitPrice,
          uomId: line.uomId,
          description: line.description,
          requirementDate: line.requirementDate,
          remarks: line.remarks,
          // The assessment carries across — unlike a copy to a different
          // customer, this is the same enquiry for the same buyer.
          feasibilityStatus: line.feasibilityStatus,
          feasibilityNotes: line.feasibilityNotes,
          createdBy: userId,
        })
        .returning();
      if (!copy) continue;

      const answers = await tx
        .select()
        .from(productRequirementAnswers)
        .where(and(eq(productRequirementAnswers.productRequirementId, line.id), eq(productRequirementAnswers.tenantId, tenantId)));
      if (answers.length === 0) continue;

      await tx.insert(productRequirementAnswers).values(
        answers.map((answer) => ({
          tenantId,
          productRequirementId: copy.id,
          questionId: answer.questionId,
          valueText: answer.valueText,
          valueNumber: answer.valueNumber,
          valueDate: answer.valueDate,
          valueTimestamp: answer.valueTimestamp,
          valueJson: answer.valueJson,
          createdBy: userId,
        })),
      );
    }
  });
}
