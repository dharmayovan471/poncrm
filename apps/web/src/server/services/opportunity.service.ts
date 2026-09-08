import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type {
  ConvertLeadToOpportunityInput,
  CreateOpportunityInput,
  MoveOpportunityStageInput,
  OpportunityListQuery,
  PipelineQuery,
  UpdateOpportunityInput,
} from '@pon/shared';
import {
  contacts,
  customers,
  db,
  leadStages,
  leads,
  lostReasons,
  opportunities,
  opportunityStageHistory,
  users,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { refreshPredictionInBackground } from './ai/prediction.service';
import { assertDivisionSelection, getDivisionCode } from './customer-division.service';
import { resolveDefaultStage, resolveStageByBehaviour, resolveStatusByBehaviour } from './crm-resolver.service';

const MONEY = 2;
const round2 = (v: number) => Math.round(v * 100) / 100;

function notDeleted() {
  return isNull(opportunities.deletedAt);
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
    .leftJoin(users, eq(users.id, opportunities.assignedTo));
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
      )!,
    );
  }
  if (query.stageId) conditions.push(eq(opportunities.stageId, query.stageId));
  if (query.customerId) conditions.push(eq(opportunities.customerId, query.customerId));
  if (query.divisionId) conditions.push(eq(opportunities.divisionId, query.divisionId));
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

    const [opportunity] = await tx
      .insert(opportunities)
      .values({
        tenantId,
        opportunityNumber,
        opportunityName: input.opportunityName,
        leadId: input.leadId,
        customerId: input.customerId,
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
        createdBy,
      })
      .returning();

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

  const { expectedValue, probabilityPercent, ...rest } = input;
  const [updated] = await db
    .update(opportunities)
    .set({
      ...rest,
      ...clearStaleDivision,
      ...(expectedValue === undefined ? {} : { expectedValue: expectedValue.toFixed(MONEY) }),
      ...(probabilityPercent === undefined ? {} : { probabilityPercent: probabilityPercent.toFixed(MONEY) }),
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(opportunities.id, id), eq(opportunities.tenantId, tenantId)))
    .returning();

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

  return createOpportunity(
    tenantId,
    {
      opportunityName: input.opportunityName || `${lead.companyName || lead.leadName} opportunity`,
      leadId,
      customerId: lead.customerId ?? undefined,
      divisionId: lead.divisionId ?? undefined,
      stageId: input.stageId,
      expectedValue: input.expectedValue ?? Number(lead.expectedValue ?? 0),
      expectedClosingDate: input.expectedClosingDate ?? lead.expectedClosingDate ?? undefined,
      assignedTo: lead.assignedTo ?? undefined,
      salesTeamId: lead.salesTeamId ?? undefined,
      territoryId: lead.territoryId ?? undefined,
      sourceId: lead.leadSourceId ?? undefined,
    },
    createdBy,
  );
}
