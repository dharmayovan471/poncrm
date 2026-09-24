import { and, asc, count, desc, eq, ilike, isNull, ne, or, type SQL } from 'drizzle-orm';
import type {
  CreateCrmMasterInput,
  CrmMasterListQuery,
  CrmMasterType,
  ReorderCrmMasterInput,
  SetTeamMembersInput,
  UpdateCrmMasterInput,
} from '@pon/shared';
import {
  activityTypes,
  campaignTypes,
  customerTypes,
  db,
  industries,
  leadSources,
  leadStages,
  leadStatuses,
  leadTemperatures,
  customerOrigins,
  customerSectors,
  lostReasons,
  marketingChannels,
  productTypes,
  salesTeamMembers,
  salesTeams,
  territories,
  users,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

/**
 * Ten CRM masters share one implementation. They differ only in which optional
 * columns they carry, so the alternative was ten near-identical services that
 * would drift apart the first time a shared rule changed.
 */
const MASTER_TABLES = {
  'lead-sources': leadSources,
  'lead-statuses': leadStatuses,
  'lead-stages': leadStages,
  'lead-temperatures': leadTemperatures,
  'customer-types': customerTypes,
  industries,
  'customer-origins': customerOrigins,
  'customer-sectors': customerSectors,
  'activity-types': activityTypes,
  'lost-reasons': lostReasons,
  'product-types': productTypes,
  territories,
  'sales-teams': salesTeams,
  'campaign-types': campaignTypes,
  'marketing-channels': marketingChannels,
} as const;

export function isCrmMasterType(value: string): value is CrmMasterType {
  return value in MASTER_TABLES;
}

const LABELS: Record<CrmMasterType, string> = {
  'lead-sources': 'Lead source',
  'lead-statuses': 'Lead status',
  'lead-stages': 'Lead stage',
  'lead-temperatures': 'Lead temperature',
  'customer-types': 'Customer type',
  industries: 'Industry',
  'customer-origins': 'Customer origin',
  'customer-sectors': 'Customer sector',
  'activity-types': 'Activity type',
  'lost-reasons': 'Lost reason',
  'product-types': 'Product type',
  territories: 'Territory',
  'sales-teams': 'Sales team',
  'campaign-types': 'Campaign type',
  'marketing-channels': 'Marketing channel',
};

export const crmMasterLabel = (type: CrmMasterType) => LABELS[type];

/** Audit entity name, e.g. `LEAD_SOURCE`. */
export const crmMasterEntity = (type: CrmMasterType) => type.replace(/-/g, '_').toUpperCase().replace(/S$/, '');

/** Which optional columns each master actually has. */
const hasBehaviour = (t: CrmMasterType) => t === 'lead-statuses' || t === 'lead-stages';
const hasDefault = (t: CrmMasterType) => t === 'lead-statuses' || t === 'lead-stages';
const hasColour = (t: CrmMasterType) => t === 'lead-statuses' || t === 'lead-stages' || t === 'lead-temperatures';
const hasProbability = (t: CrmMasterType) => t === 'lead-stages';
const hasRegion = (t: CrmMasterType) => t === 'territories';
const hasManager = (t: CrmMasterType) => t === 'territories' || t === 'sales-teams';
const hasTerritory = (t: CrmMasterType) => t === 'sales-teams';

/** Drops fields the target table has no column for. */
function shapeValues(type: CrmMasterType, input: CreateCrmMasterInput | UpdateCrmMasterInput) {
  const values: Record<string, unknown> = {
    code: input.code,
    name: input.name,
    description: input.description,
    sortOrder: input.sortOrder,
    isActive: input.isActive,
  };
  if (hasBehaviour(type)) values['behaviour'] = input.behaviour;
  if (hasDefault(type)) values['isDefault'] = input.isDefault;
  if (hasColour(type)) values['colour'] = input.colour;
  if (hasProbability(type) && input.probabilityPercent !== undefined) {
    values['probabilityPercent'] = input.probabilityPercent.toFixed(2);
  }
  if (hasRegion(type)) values['region'] = input.region;
  if (hasManager(type)) values['managerId'] = input.managerId;
  if (hasTerritory(type)) values['territoryId'] = input.territoryId;

  for (const key of Object.keys(values)) if (values[key] === undefined) delete values[key];
  return values;
}

export async function listCrmMasters(type: CrmMasterType, tenantId: string, query: CrmMasterListQuery) {
  const table = MASTER_TABLES[type];
  const conditions: SQL[] = [eq(table.tenantId, tenantId), isNull(table.deletedAt)];
  if (query.search) {
    conditions.push(or(ilike(table.name, `%${query.search}%`), ilike(table.code, `%${query.search}%`))!);
  }
  if (query.isActive !== undefined) conditions.push(eq(table.isActive, query.isActive));
  if (query.behaviour && hasBehaviour(type)) {
    conditions.push(eq((table as typeof leadStatuses).behaviour, query.behaviour));
  }
  const where = and(...conditions);

  const sortColumn = {
    sortOrder: table.sortOrder,
    code: table.code,
    name: table.name,
    createdAt: table.createdAt,
  }[query.sortBy];
  const direction = query.sortDir === 'asc' ? asc : desc;

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(table)
      .where(where)
      // Ties on sort order fall back to name, so the list never reshuffles
      // between two identical requests.
      .orderBy(direction(sortColumn), asc(table.name))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(table).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return {
    items,
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getCrmMasterById(type: CrmMasterType, tenantId: string, id: string) {
  const table = MASTER_TABLES[type];
  const [row] = await db
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.tenantId, tenantId), isNull(table.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError(LABELS[type]);
  return row;
}

/** Live rows only — a soft-deleted row has released its code. */
async function assertCodeAvailable(type: CrmMasterType, tenantId: string, code: string, excludeId?: string) {
  const table = MASTER_TABLES[type];
  const conditions: SQL[] = [eq(table.tenantId, tenantId), eq(table.code, code), isNull(table.deletedAt)];
  if (excludeId) conditions.push(ne(table.id, excludeId));
  const [clash] = await db.select({ id: table.id }).from(table).where(and(...conditions)).limit(1);
  if (clash) throw new ConflictError(`${LABELS[type]} code "${code}" is already in use`);
}

/** Promoting a default demotes the incumbent; the database allows only one. */
async function demoteOtherDefaults(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  type: CrmMasterType,
  tenantId: string,
  keepId?: string,
) {
  const table = MASTER_TABLES[type] as typeof leadStatuses;
  const conditions: SQL[] = [eq(table.tenantId, tenantId), eq(table.isDefault, true)];
  if (keepId) conditions.push(ne(table.id, keepId));
  await tx.update(table).set({ isDefault: false, updatedAt: new Date() }).where(and(...conditions));
}

export async function createCrmMaster(
  type: CrmMasterType,
  tenantId: string,
  input: CreateCrmMasterInput,
  createdBy: string,
) {
  await assertCodeAvailable(type, tenantId, input.code);
  const table = MASTER_TABLES[type];

  return db.transaction(async (tx) => {
    if (hasDefault(type) && input.isDefault) await demoteOtherDefaults(tx, type, tenantId);

    const [row] = await tx
      .insert(table)
      .values({ ...shapeValues(type, input), tenantId, createdBy } as typeof table.$inferInsert)
      .returning();
    if (!row) throw new Error(`Failed to create ${LABELS[type].toLowerCase()}`);
    return row;
  });
}

export async function updateCrmMaster(
  type: CrmMasterType,
  tenantId: string,
  id: string,
  input: UpdateCrmMasterInput,
  updatedBy: string,
) {
  const existing = await getCrmMasterById(type, tenantId, id);
  if (input.code && input.code !== existing.code) await assertCodeAvailable(type, tenantId, input.code, id);

  const table = MASTER_TABLES[type];

  return db.transaction(async (tx) => {
    if (hasDefault(type)) {
      if (input.isDefault === true) await demoteOtherDefaults(tx, type, tenantId, id);
      // Clearing the only default would leave new leads with nowhere to land.
      if (input.isDefault === false && (existing as typeof leadStatuses.$inferSelect).isDefault) {
        throw new ConflictError(`Set another ${LABELS[type].toLowerCase()} as the default first.`);
      }
    }

    const [updated] = await tx
      .update(table)
      .set({ ...shapeValues(type, input), updatedBy, updatedAt: new Date() })
      .where(and(eq(table.id, id), eq(table.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function deleteCrmMaster(type: CrmMasterType, tenantId: string, id: string, deletedBy: string) {
  const existing = await getCrmMasterById(type, tenantId, id);
  const table = MASTER_TABLES[type];

  if (hasDefault(type) && (existing as typeof leadStatuses.$inferSelect).isDefault) {
    throw new ConflictError(`The default ${LABELS[type].toLowerCase()} cannot be deleted. Promote another one first.`);
  }

  await db
    .update(table)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(table.id, id), eq(table.tenantId, tenantId)));

  return existing;
}

/** Applies a whole new ordering in one transaction so the list never half-moves. */
export async function reorderCrmMaster(
  type: CrmMasterType,
  tenantId: string,
  input: ReorderCrmMasterInput,
  updatedBy: string,
) {
  const table = MASTER_TABLES[type];
  return db.transaction(async (tx) => {
    for (const item of input.items) {
      await tx
        .update(table)
        .set({ sortOrder: item.sortOrder, updatedBy, updatedAt: new Date() })
        .where(and(eq(table.id, item.id), eq(table.tenantId, tenantId)));
    }
    return { reordered: input.items.length };
  });
}

/* ------------------------------------------------------------------ */
/* Sales team membership                                               */
/* ------------------------------------------------------------------ */

export async function listTeamMembers(tenantId: string, salesTeamId: string) {
  await getCrmMasterById('sales-teams', tenantId, salesTeamId);
  return db
    .select({
      id: salesTeamMembers.id,
      userId: salesTeamMembers.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      isLead: salesTeamMembers.isLead,
    })
    .from(salesTeamMembers)
    .innerJoin(users, eq(users.id, salesTeamMembers.userId))
    .where(and(eq(salesTeamMembers.tenantId, tenantId), eq(salesTeamMembers.salesTeamId, salesTeamId)))
    .orderBy(desc(salesTeamMembers.isLead), asc(users.firstName));
}

/**
 * Replaces a team's membership wholesale.
 *
 * Every user is re-checked against the tenant: the ids arrive from the client,
 * and admitting a user from another tenant would leak their name and email
 * through every subsequent team listing.
 */
export async function setTeamMembers(
  tenantId: string,
  salesTeamId: string,
  input: SetTeamMembersInput,
  actorId: string,
) {
  await getCrmMasterById('sales-teams', tenantId, salesTeamId);

  const unique = [...new Set(input.userIds)];
  if (unique.length > 0) {
    const valid = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.tenantId, tenantId), isNull(users.deletedAt)));
    const allowed = new Set(valid.map((u) => u.id));
    if (unique.some((id) => !allowed.has(id))) throw new NotFoundError('User');
  }
  if (input.leadUserId && !unique.includes(input.leadUserId)) {
    throw new ConflictError('The team lead must also be a member of the team');
  }

  return db.transaction(async (tx) => {
    await tx
      .delete(salesTeamMembers)
      .where(and(eq(salesTeamMembers.tenantId, tenantId), eq(salesTeamMembers.salesTeamId, salesTeamId)));

    if (unique.length > 0) {
      await tx.insert(salesTeamMembers).values(
        unique.map((userId) => ({
          tenantId,
          salesTeamId,
          userId,
          isLead: userId === input.leadUserId,
          createdBy: actorId,
        })),
      );
    }
    return { members: unique.length };
  });
}
