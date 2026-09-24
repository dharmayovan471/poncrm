import { and, asc, count, eq, ilike, isNull, or, type SQL } from 'drizzle-orm';
import type { CreateCustomerDivisionInput, CustomerDivisionListQuery, UpdateCustomerDivisionInput } from '@pon/shared';
import { contacts, customerDivisions, customers, db, leads, opportunities } from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';
import type { DbLike } from './number-series.service';

async function assertCustomerBelongsToTenant(tenantId: string, customerId: string) {
  const [row] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.tenantId, tenantId))).limit(1);
  if (!row) throw new NotFoundError('Customer');
}

export async function listDivisionsForCustomer(tenantId: string, customerId: string, query: CustomerDivisionListQuery) {
  await assertCustomerBelongsToTenant(tenantId, customerId);

  const conditions: SQL[] = [eq(customerDivisions.tenantId, tenantId), eq(customerDivisions.customerId, customerId), isNull(customerDivisions.deletedAt)];
  if (query.isActive !== undefined) conditions.push(eq(customerDivisions.isActive, query.isActive));
  if (query.search) {
    conditions.push(or(ilike(customerDivisions.divisionName, `%${query.search}%`), ilike(customerDivisions.divisionCode, `%${query.search}%`))!);
  }

  const where = and(...conditions);
  const [items, totalRows] = await Promise.all([
    db.select().from(customerDivisions).where(where).orderBy(asc(customerDivisions.divisionName)).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(customerDivisions).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getDivisionById(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(customerDivisions)
    .where(and(eq(customerDivisions.id, id), eq(customerDivisions.tenantId, tenantId), isNull(customerDivisions.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Division');
  return row;
}

/** Used by Lead/Opportunity create/update to enforce item 12: the division must belong to the given customer and tenant, and must be active for new attachments. */
export async function assertDivisionBelongsToCustomer(tenantId: string, divisionId: string, customerId: string, requireActive: boolean) {
  const [row] = await db
    .select({ id: customerDivisions.id, isActive: customerDivisions.isActive })
    .from(customerDivisions)
    .where(and(eq(customerDivisions.id, divisionId), eq(customerDivisions.tenantId, tenantId), eq(customerDivisions.customerId, customerId), isNull(customerDivisions.deletedAt)))
    .limit(1);
  if (!row) throw new ConflictError('That division does not belong to the selected customer');
  if (requireActive && !row.isActive) throw new ConflictError('That division is inactive and cannot be selected');
}

/**
 * Shared by Lead and Opportunity create/update — item 4's "Division is
 * required where applicable" plus item 12's belongs-to-customer/active
 * checks, in one place so the two callers can't drift.
 */
export async function assertDivisionSelection(tenantId: string, customerId: string | undefined, divisionId: string | undefined) {
  if (divisionId) {
    if (!customerId) throw new ConflictError('Select a customer for this division');
    await assertDivisionBelongsToCustomer(tenantId, divisionId, customerId, true);
    return;
  }
  if (!customerId) return;

  const [anyActiveDivision] = await db
    .select({ id: customerDivisions.id })
    .from(customerDivisions)
    .where(and(eq(customerDivisions.tenantId, tenantId), eq(customerDivisions.customerId, customerId), eq(customerDivisions.isActive, true), isNull(customerDivisions.deletedAt)))
    .limit(1);
  if (anyActiveDivision) throw new ConflictError('This customer has divisions — select one');
}

/**
 * Resolves a division's code for the numbering engine's optional
 * DIVISION_CODE segment. Accepts an optional transaction handle — this is
 * called from inside `createLead`/`createOpportunity`'s own
 * `db.transaction(...)`, and reusing that connection (rather than the plain
 * `db` import borrowing a second one from the pool) is exactly the
 * discipline that prevented the numbering phase's connection-pool deadlock;
 * repeating that mistake here would reintroduce the same bug class.
 */
export async function getDivisionCode(tenantId: string, divisionId: string | undefined, conn: DbLike = db) {
  if (!divisionId) return undefined;
  const [row] = await conn.select({ divisionCode: customerDivisions.divisionCode }).from(customerDivisions).where(and(eq(customerDivisions.id, divisionId), eq(customerDivisions.tenantId, tenantId))).limit(1);
  return row?.divisionCode;
}

export async function createDivision(tenantId: string, customerId: string, input: CreateCustomerDivisionInput, createdBy: string) {
  await assertCustomerBelongsToTenant(tenantId, customerId);
  try {
    const [row] = await db
      .insert(customerDivisions)
      .values({
        ...input,
        tenantId,
        customerId,
        email: input.email || undefined,
        latitude: input.latitude === undefined ? undefined : input.latitude.toFixed(7),
        longitude: input.longitude === undefined ? undefined : input.longitude.toFixed(7),
        createdBy,
      })
      .returning();
    if (!row) throw new Error('Failed to create division');
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Division code "${input.divisionCode}" is already in use for this customer`);
    throw error;
  }
}

export async function updateDivision(tenantId: string, id: string, input: UpdateCustomerDivisionInput, updatedBy: string) {
  const existing = await getDivisionById(tenantId, id);
  // The owning customer never changes on update — moving a division to another customer is a delete plus a create, same rule this app already applies to Contacts.
  const { customerId: _ignored, ...editable } = input;
  try {
    const [updated] = await db
      .update(customerDivisions)
      .set({
        ...editable,
        email: input.email || undefined,
        latitude: input.latitude === undefined ? undefined : input.latitude.toFixed(7),
        longitude: input.longitude === undefined ? undefined : input.longitude.toFixed(7),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(customerDivisions.id, id), eq(customerDivisions.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Division code "${input.divisionCode}" is already in use for this customer`);
    throw error;
  }
}

export async function deleteDivision(tenantId: string, id: string, deletedBy: string) {
  const existing = await getDivisionById(tenantId, id);

  const [leadRef] = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.tenantId, tenantId), eq(leads.divisionId, id))).limit(1);
  if (leadRef) throw new ConflictError('This division is referenced by a Lead and cannot be deleted');
  const [oppRef] = await db.select({ id: opportunities.id }).from(opportunities).where(and(eq(opportunities.tenantId, tenantId), eq(opportunities.divisionId, id))).limit(1);
  if (oppRef) throw new ConflictError('This division is referenced by an Opportunity and cannot be deleted');

  await db
    .update(customerDivisions)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(customerDivisions.id, id), eq(customerDivisions.tenantId, tenantId)));

  return existing;
}

/** Item 7's Divisions-tab summary — one grouped query per metric, cheap enough not to warrant a materialised view yet. */
export async function divisionSummaryForCustomer(tenantId: string, customerId: string) {
  const [leadCounts, oppCounts, contactCounts] = await Promise.all([
    db
      .select({ divisionId: leads.divisionId, value: count() })
      .from(leads)
      .where(and(eq(leads.tenantId, tenantId), eq(leads.customerId, customerId), isNull(leads.deletedAt)))
      .groupBy(leads.divisionId),
    db
      .select({ divisionId: opportunities.divisionId, value: count() })
      .from(opportunities)
      .where(and(eq(opportunities.tenantId, tenantId), eq(opportunities.customerId, customerId)))
      .groupBy(opportunities.divisionId),
    // A division may hold as many contacts as it needs; the tab shows how many
    // so the row's expandable contact list is visibly worth opening.
    db
      .select({ divisionId: contacts.divisionId, value: count() })
      .from(contacts)
      .where(and(eq(contacts.tenantId, tenantId), eq(contacts.customerId, customerId), isNull(contacts.deletedAt)))
      .groupBy(contacts.divisionId),
  ]);

  const leadsByDivision = new Map(leadCounts.map((r) => [r.divisionId, r.value]));
  const oppsByDivision = new Map(oppCounts.map((r) => [r.divisionId, r.value]));
  const contactsByDivision = new Map(contactCounts.map((r) => [r.divisionId, r.value]));
  return { leadsByDivision, oppsByDivision, contactsByDivision };
}
