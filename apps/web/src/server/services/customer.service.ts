import { and, asc, count, desc, eq, ilike, isNull, ne, or, type SQL } from 'drizzle-orm';
import type {
  ContactListQuery,
  ConvertLeadToCustomerInput,
  CreateBankDetailInput,
  CreateContactInput,
  CreateCustomerInput,
  CustomerListQuery,
  UpdateBankDetailInput,
  UpdateContactInput,
  UpdateCustomerInput,
} from '@pon/shared';
import {
  contacts,
  currencies,
  customerBankDetails,
  customerOrigins,
  customers,
  customerSectors,
  customerTypes,
  db,
  industries,
  leads,
  opportunities,
  paymentTermsMaster,
  priceLists,
  territories,
  users,
} from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { assertDivisionBelongsToCustomer } from './customer-division.service';

function notDeleted() {
  return isNull(customers.deletedAt);
}

/**
 * Rejects master ids that belong to another tenant.
 *
 * These arrive from the browser. The foreign key alone would not catch a row
 * owned by a different tenant of the same database — it would happily attach
 * another company's territory to this customer.
 */
async function assertCustomerMastersBelongToTenant(tenantId: string, input: Partial<CreateCustomerInput>) {
  type MasterTable = typeof customerTypes | typeof industries | typeof territories | typeof customerOrigins | typeof customerSectors;
  const checks: Array<[string | undefined, MasterTable, string]> = [
    [input.customerTypeId, customerTypes, 'customer type'],
    [input.industryId, industries, 'industry'],
    [input.territoryId, territories, 'territory'],
    [input.originId, customerOrigins, 'customer origin'],
    [input.sectorId, customerSectors, 'customer sector'],
  ];
  for (const [id, table, label] of checks) {
    if (!id) continue;
    const [row] = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, id), eq(table.tenantId, tenantId), isNull(table.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError(`That ${label} does not exist`);
  }

  if (input.paymentTermId) {
    const [row] = await db
      .select({ id: paymentTermsMaster.id })
      .from(paymentTermsMaster)
      .where(
        and(
          eq(paymentTermsMaster.id, input.paymentTermId),
          eq(paymentTermsMaster.tenantId, tenantId),
          isNull(paymentTermsMaster.deletedAt),
        ),
      )
      .limit(1);
    if (!row) throw new ConflictError('That payment term does not exist');
  }
  if (input.currencyId) {
    const [row] = await db
      .select({ id: currencies.id })
      .from(currencies)
      .where(and(eq(currencies.id, input.currencyId), eq(currencies.tenantId, tenantId), isNull(currencies.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError('That currency does not exist');
  }
  if (input.assignedTo) {
    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, input.assignedTo), eq(users.tenantId, tenantId), isNull(users.deletedAt)))
      .limit(1);
    if (!row) throw new NotFoundError('User');
  }
  if (input.priceListId) {
    // An inactive list is rejected here rather than silently accepted: assigning
    // one would leave the customer resolving to standard prices with nothing on
    // screen explaining why their agreed list is being ignored.
    const [row] = await db
      .select({ id: priceLists.id, isActive: priceLists.isActive })
      .from(priceLists)
      .where(and(eq(priceLists.id, input.priceListId), eq(priceLists.tenantId, tenantId), isNull(priceLists.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError('That price list does not exist');
    if (!row.isActive) throw new ConflictError('That price list is inactive and cannot be assigned');
  }
}

/** An existing account with the same email, mobile or name. */
export async function findDuplicateCustomer(tenantId: string, input: { email?: string; mobile?: string; customerName?: string }) {
  const clauses: SQL[] = [];
  if (input.email) clauses.push(eq(customers.email, input.email));
  if (input.mobile) clauses.push(eq(customers.mobile, input.mobile));
  if (input.customerName) clauses.push(ilike(customers.customerName, input.customerName));
  if (clauses.length === 0) return null;

  const [row] = await db
    .select({ id: customers.id, customerName: customers.customerName, customerCode: customers.customerCode })
    .from(customers)
    .where(and(eq(customers.tenantId, tenantId), notDeleted(), or(...clauses)!))
    .limit(1);
  return row ?? null;
}

/** Powers both the live "is this code taken?" check and the create/update duplicate guard. `excludeId` lets an edit check against every *other* customer. */
export async function findCustomerByCode(tenantId: string, customerCode: string, excludeId?: string) {
  const conditions = [eq(customers.tenantId, tenantId), notDeleted(), eq(customers.customerCode, customerCode)];
  if (excludeId) conditions.push(ne(customers.id, excludeId));
  return db.query.customers.findFirst({ where: and(...conditions) });
}

export async function listCustomers(tenantId: string, query: CustomerListQuery) {
  const conditions: SQL[] = [eq(customers.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(
        ilike(customers.customerName, `%${query.search}%`),
        ilike(customers.customerCode, `%${query.search}%`),
        ilike(customers.shortCode, `%${query.search}%`),
        ilike(customers.email, `%${query.search}%`),
        ilike(customers.mobile, `%${query.search}%`),
      )!,
    );
  }
  if (query.status) conditions.push(eq(customers.status, query.status));
  if (query.customerTypeId) conditions.push(eq(customers.customerTypeId, query.customerTypeId));
  if (query.industryId) conditions.push(eq(customers.industryId, query.industryId));
  if (query.territoryId) conditions.push(eq(customers.territoryId, query.territoryId));
  if (query.assignedTo) conditions.push(eq(customers.assignedTo, query.assignedTo));
  const where = and(...conditions);

  const sortColumn = {
    customerName: customers.customerName,
    customerCode: customers.customerCode,
    createdAt: customers.createdAt,
    status: customers.status,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        customer: customers,
        customerTypeName: customerTypes.name,
        industryName: industries.name,
        originName: customerOrigins.name,
        sectorName: customerSectors.name,
        territoryName: territories.name,
        currencyCode: currencies.code,
        // Counted here so the list does not fire one request per row.
        contactCount: db.$count(contacts, and(eq(contacts.customerId, customers.id), isNull(contacts.deletedAt))),
      })
      .from(customers)
      .leftJoin(customerTypes, eq(customerTypes.id, customers.customerTypeId))
      .leftJoin(industries, eq(industries.id, customers.industryId))
      .leftJoin(customerOrigins, eq(customerOrigins.id, customers.originId))
      .leftJoin(customerSectors, eq(customerSectors.id, customers.sectorId))
      .leftJoin(territories, eq(territories.id, customers.territoryId))
      .leftJoin(currencies, eq(currencies.id, customers.currencyId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(customers).where(where),
  ]);

  const items = rows.map(({ customer, ...joined }) => ({ ...customer, ...joined }));
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getCustomerById(tenantId: string, id: string) {
  const [row] = await db
    .select({
      customer: customers,
      customerTypeName: customerTypes.name,
      industryName: industries.name,
      originName: customerOrigins.name,
      sectorName: customerSectors.name,
      territoryName: territories.name,
      currencyCode: currencies.code,
      paymentTermName: paymentTermsMaster.name,
      paymentTermDays: paymentTermsMaster.days,
      /** Named so the detail screen can say which list prices this account, not just hold its id. */
      priceListName: priceLists.name,
      priceListCode: priceLists.code,
    })
    .from(customers)
    .leftJoin(customerTypes, eq(customerTypes.id, customers.customerTypeId))
    .leftJoin(industries, eq(industries.id, customers.industryId))
    .leftJoin(customerOrigins, eq(customerOrigins.id, customers.originId))
    .leftJoin(customerSectors, eq(customerSectors.id, customers.sectorId))
    .leftJoin(territories, eq(territories.id, customers.territoryId))
    .leftJoin(priceLists, eq(priceLists.id, customers.priceListId))
    .leftJoin(currencies, eq(currencies.id, customers.currencyId))
    .leftJoin(paymentTermsMaster, eq(paymentTermsMaster.id, customers.paymentTermId))
    .where(and(eq(customers.id, id), eq(customers.tenantId, tenantId), notDeleted()))
    .limit(1);

  if (!row) throw new NotFoundError('Customer');

  const customerContacts = await listContacts(tenantId, { customerId: id, page: 1, pageSize: 100, sortBy: 'contactName', sortDir: 'asc' });

  const { customer, ...joined } = row;
  return { ...customer, ...joined, contacts: customerContacts.items };
}

export async function createCustomer(tenantId: string, input: CreateCustomerInput, createdBy: string) {
  await assertCustomerMastersBelongToTenant(tenantId, input);

  if (!input.confirmDuplicate) {
    const duplicate = await findDuplicateCustomer(tenantId, {
      email: input.email || undefined,
      mobile: input.mobile || undefined,
      customerName: input.customerName,
    });
    if (duplicate) {
      throw new ConflictError(
        `Possible duplicate: "${duplicate.customerName}" (${duplicate.customerCode}) already matches on name, email or mobile`,
      );
    }
  }

  return db.transaction(async (tx) => {
    // A supplied code wins; otherwise take the next from the tenant's series.
    const customerCode = input.customerCode?.trim() || (await allocateDocumentNumber(tx, tenantId, 'CUSTOMER'));
    const shortCode = input.shortCode?.trim() || undefined;

    const { confirmDuplicate: _ignored, creditLimit, email, latitude, longitude, factoryLatitude, factoryLongitude, priceListId, ...rest } = input;
    try {
      const [customer] = await tx
        .insert(customers)
        .values({
          ...rest,
          tenantId,
          customerCode,
          shortCode,
          email: email || undefined,
          priceListId: priceListId || undefined,
          creditLimit: creditLimit === undefined ? undefined : creditLimit.toFixed(2),
          latitude: latitude === undefined ? undefined : latitude.toFixed(7),
          longitude: longitude === undefined ? undefined : longitude.toFixed(7),
          factoryLatitude: factoryLatitude === undefined ? undefined : factoryLatitude.toFixed(7),
          factoryLongitude: factoryLongitude === undefined ? undefined : factoryLongitude.toFixed(7),
          createdBy,
        })
        .returning();
      return customer!;
    } catch (error) {
      throw conflictFromUniqueViolation(error, customerCode, shortCode);
    }
  });
}

/** Distinguishes which unique constraint fired so the message names the actual conflicting field. */
function conflictFromUniqueViolation(error: unknown, customerCode: string, shortCode?: string): unknown {
  for (let cur: unknown = error, d = 0; cur && d < 5; d += 1) {
    const c = cur as { code?: string; constraint?: string };
    if (c.code === '23505') {
      if (c.constraint === 'customers_tenant_short_code_idx') {
        return new ConflictError(`Short code "${shortCode}" is already in use`);
      }
      return new ConflictError(`Customer code "${customerCode}" is already in use`);
    }
    cur = (cur as { cause?: unknown }).cause;
  }
  return error;
}

/**
 * A short, memorable handle from a customer name — "ABC Engineering Private
 * Limited" -> "ABCENG". A starting point for the user to accept or edit, not
 * a guaranteed-unique value; the unique index is what actually enforces it.
 */
export function suggestShortCode(customerName: string): string {
  const stopWords = new Set(['private', 'limited', 'pvt', 'ltd', 'llp', 'inc', 'corp', 'corporation', 'company', 'co', 'the', 'and']);
  const words = customerName
    .toUpperCase()
    .replace(/[^A-Za-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !stopWords.has(w.toLowerCase()));
  if (words.length === 0) return '';
  if (words.length === 1) return words[0]!.slice(0, 10);
  return words
    .slice(0, 3)
    .map((w) => w.slice(0, 4))
    .join('')
    .slice(0, 15);
}

export async function updateCustomer(tenantId: string, id: string, input: UpdateCustomerInput, updatedBy: string) {
  const existing = await getCustomerById(tenantId, id);
  await assertCustomerMastersBelongToTenant(tenantId, input);

  const { creditLimit, email, latitude, longitude, factoryLatitude, factoryLongitude, priceListId, customerCode: rawCustomerCode, ...rest } = input;
  // A blank string means "leave it alone" — same convention as every other
  // optional text field here — it never clears an existing customer code.
  const customerCode = rawCustomerCode?.trim() || undefined;
  try {
    const [updated] = await db
      .update(customers)
      .set({
        ...rest,
        ...(customerCode ? { customerCode } : {}),
        ...(email === undefined ? {} : { email: email || null }),
        ...(priceListId === undefined ? {} : { priceListId: priceListId || null }),
        ...(creditLimit === undefined ? {} : { creditLimit: creditLimit.toFixed(2) }),
        ...(latitude === undefined ? {} : { latitude: latitude.toFixed(7) }),
        ...(longitude === undefined ? {} : { longitude: longitude.toFixed(7) }),
        ...(factoryLatitude === undefined ? {} : { factoryLatitude: factoryLatitude.toFixed(7) }),
        ...(factoryLongitude === undefined ? {} : { factoryLongitude: factoryLongitude.toFixed(7) }),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(customers.id, id), eq(customers.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  } catch (error) {
    throw conflictFromUniqueViolation(error, customerCode ?? existing.customerCode, input.shortCode);
  }
}

export async function deleteCustomer(tenantId: string, id: string, deletedBy: string) {
  const existing = await getCustomerById(tenantId, id);
  await db
    .update(customers)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(customers.id, id), eq(customers.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Contacts                                                            */
/* ------------------------------------------------------------------ */

export async function listContacts(tenantId: string, query: ContactListQuery) {
  const conditions: SQL[] = [eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)];
  if (query.customerId) conditions.push(eq(contacts.customerId, query.customerId));
  if (query.leadId) conditions.push(eq(contacts.leadId, query.leadId));
  if (query.opportunityId) conditions.push(eq(contacts.opportunityId, query.opportunityId));
  if (query.divisionId) conditions.push(eq(contacts.divisionId, query.divisionId));
  if (query.contactRole) conditions.push(eq(contacts.contactRole, query.contactRole));
  if (query.isActive !== undefined) conditions.push(eq(contacts.isActive, query.isActive));
  if (query.search) {
    conditions.push(
      or(
        ilike(contacts.contactName, `%${query.search}%`),
        ilike(contacts.email, `%${query.search}%`),
        ilike(contacts.mobile, `%${query.search}%`),
      )!,
    );
  }
  const where = and(...conditions);

  const sortColumn = { contactName: contacts.contactName, createdAt: contacts.createdAt }[query.sortBy];
  const direction = query.sortDir === 'asc' ? asc : desc;

  const [rows, totalRows] = await Promise.all([
    db
      .select({ contact: contacts, customerName: customers.customerName, customerCode: customers.customerCode, leadName: leads.leadName })
      .from(contacts)
      // Left joins: a lead-scoped contact has no customer row, and vice versa.
      .leftJoin(customers, eq(customers.id, contacts.customerId))
      .leftJoin(leads, eq(leads.id, contacts.leadId))
      .where(where)
      // Primary first, then by name — the person you most likely want is top.
      .orderBy(desc(contacts.isPrimary), direction(sortColumn))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(contacts).where(where),
  ]);

  const items = rows.map(({ contact, ...joined }) => ({ ...contact, ...joined }));
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getContactById(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, id), eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Contact');
  return row;
}

type ContactParent = { customerId?: string | null; leadId?: string | null; opportunityId?: string | null; divisionId?: string | null };

/**
 * The `eq()` for whichever parent is set — a contact belongs to exactly one
 * of customer/lead. A division narrows this further: when set, the "primary"
 * competition pool is scoped to just that division rather than the whole
 * customer, so each division gets its own independent primary contact — see
 * `contacts_division_primary_idx` and the narrowed `contacts_customer_primary_idx`.
 */
function parentCondition(parent: ContactParent): SQL {
  if (parent.divisionId) return eq(contacts.divisionId, parent.divisionId);
  if (parent.customerId) return eq(contacts.customerId, parent.customerId);
  if (parent.opportunityId) return eq(contacts.opportunityId, parent.opportunityId);
  return eq(contacts.leadId, parent.leadId!);
}

async function assertContactParentBelongsToTenant(tenantId: string, parent: ContactParent) {
  if (parent.customerId) {
    await getCustomerById(tenantId, parent.customerId); // throws NotFoundError if missing/foreign
  } else if (parent.opportunityId) {
    const row = await db.query.opportunities.findFirst({
      where: and(eq(opportunities.id, parent.opportunityId), eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)),
    });
    if (!row) throw new NotFoundError('Opportunity');
  } else {
    const row = await db.query.leads.findFirst({ where: and(eq(leads.id, parent.leadId!), eq(leads.tenantId, tenantId), isNull(leads.deletedAt)) });
    if (!row) throw new NotFoundError('Lead');
  }
  if (parent.divisionId) await assertDivisionBelongsToCustomer(tenantId, parent.divisionId, parent.customerId!, false);
}

/** Demotes the incumbent primary; the database permits only one per parent. */
async function demoteOtherPrimaries(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  tenantId: string,
  parent: ContactParent,
  keepId?: string,
) {
  const conditions: SQL[] = [eq(contacts.tenantId, tenantId), parentCondition(parent), eq(contacts.isPrimary, true)];
  if (keepId) conditions.push(ne(contacts.id, keepId));
  await tx.update(contacts).set({ isPrimary: false, updatedAt: new Date() }).where(and(...conditions));
}

export async function createContact(tenantId: string, input: CreateContactInput, createdBy: string) {
  const parent: ContactParent = { customerId: input.customerId, leadId: input.leadId, opportunityId: input.opportunityId, divisionId: input.divisionId };
  // Confirms the parent is this tenant's before attaching a person to it.
  await assertContactParentBelongsToTenant(tenantId, parent);

  try {
    return await db.transaction(async (tx) => {
      // The first contact on a parent is its primary — otherwise every new
      // customer/lead would have contacts but no obvious one to call.
      const existingCount = (await tx.select({ total: count() }).from(contacts).where(and(parentCondition(parent), isNull(contacts.deletedAt))))[0]?.total ?? 0;
      const isPrimary = input.isPrimary || existingCount === 0;

      if (isPrimary) await demoteOtherPrimaries(tx, tenantId, parent);

      const { email, ...rest } = input;
      const [contact] = await tx
        .insert(contacts)
        .values({ ...rest, isPrimary, email: email || undefined, tenantId, createdBy })
        .returning();
      return contact!;
    });
  } catch (error) {
    // Two contacts created concurrently for a brand-new parent can both read
    // "no primary exists yet" before either commits — the second to commit
    // loses the race on the one-primary-per-parent index. That's not a real
    // conflict, just "someone else already claimed primary" — retried once
    // as non-primary rather than surfacing a 500 for it.
    if (isUniqueViolation(error) && !input.isPrimary) {
      const { email, ...rest } = input;
      const [contact] = await db
        .insert(contacts)
        .values({ ...rest, isPrimary: false, email: email || undefined, tenantId, createdBy })
        .returning();
      return contact!;
    }
    throw error;
  }
}

export async function updateContact(tenantId: string, id: string, input: UpdateContactInput, updatedBy: string) {
  const existing = await getContactById(tenantId, id);
  const parent: ContactParent = { customerId: existing.customerId, leadId: existing.leadId, opportunityId: existing.opportunityId, divisionId: existing.divisionId };

  return db.transaction(async (tx) => {
    if (input.isPrimary === true) await demoteOtherPrimaries(tx, tenantId, parent, id);

    // Clearing the only primary would leave the parent with nobody to call.
    if (input.isPrimary === false && existing.isPrimary) {
      throw new ConflictError('Set another contact as primary first.');
    }

    const { email, ...rest } = input;
    const [updated] = await tx
      .update(contacts)
      .set({
        ...rest,
        ...(email === undefined ? {} : { email: email || null }),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(contacts.id, id), eq(contacts.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function deleteContact(tenantId: string, id: string, deletedBy: string) {
  const existing = await getContactById(tenantId, id);
  const parent: ContactParent = { customerId: existing.customerId, leadId: existing.leadId, divisionId: existing.divisionId };

  return db.transaction(async (tx) => {
    await tx
      .update(contacts)
      .set({ deletedAt: new Date(), isPrimary: false, updatedBy: deletedBy, updatedAt: new Date() })
      .where(and(eq(contacts.id, id), eq(contacts.tenantId, tenantId)));

    // Promote the next contact so the parent is never left without a primary.
    if (existing.isPrimary) {
      const [next] = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(and(parentCondition(parent), isNull(contacts.deletedAt)))
        .orderBy(asc(contacts.createdAt))
        .limit(1);
      if (next) {
        await tx.update(contacts).set({ isPrimary: true, updatedAt: new Date() }).where(eq(contacts.id, next.id));
      }
    }

    return existing;
  });
}

/* ------------------------------------------------------------------ */
/* Lead conversion                                                     */
/* ------------------------------------------------------------------ */

/**
 * Turns a lead into a customer account.
 *
 * Idempotent by construction: the unique index on `converted_from_lead_id`
 * means a lead can produce exactly one account, so a double-click cannot
 * create two customers for the same lead.
 */
export async function convertLeadToCustomer(
  tenantId: string,
  leadId: string,
  input: ConvertLeadToCustomerInput,
  createdBy: string,
) {
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.tenantId, tenantId), isNull(leads.deletedAt)))
    .limit(1);
  if (!lead) throw new NotFoundError('Lead');

  const [already] = await db
    .select({ id: customers.id, customerCode: customers.customerCode })
    .from(customers)
    .where(and(eq(customers.tenantId, tenantId), eq(customers.convertedFromLeadId, leadId), notDeleted()))
    .limit(1);
  if (already) {
    throw new ConflictError(`This lead has already been converted to customer ${already.customerCode}`);
  }

  return db.transaction(async (tx) => {
    const customerCode = input.customerCode?.trim() || (await allocateDocumentNumber(tx, tenantId, 'CUSTOMER'));

    const [customer] = await tx
      .insert(customers)
      .values({
        tenantId,
        customerCode,
        customerName: lead.companyName || lead.leadName,
        companyName: lead.companyName,
        customerTypeId: input.customerTypeId,
        industryId: lead.industryId,
        email: lead.email,
        mobile: lead.mobile,
        addressLine1: lead.addressLine1,
        city: lead.city,
        state: lead.state,
        country: lead.country,
        territoryId: lead.territoryId,
        assignedTo: lead.assignedTo,
        paymentTermId: input.paymentTermId,
        creditLimit: input.creditLimit === undefined ? undefined : input.creditLimit.toFixed(2),
        convertedFromLeadId: leadId,
        createdBy,
      })
      .returning();

    if (!customer) throw new Error('Failed to create customer from lead');

    let contact = null;
    if (input.createContact && (lead.contactPerson || lead.leadName)) {
      [contact] = await tx
        .insert(contacts)
        .values({
          tenantId,
          customerId: customer.id,
          contactName: lead.contactPerson || lead.leadName,
          email: lead.email,
          mobile: lead.mobile,
          alternateMobile: lead.alternateMobile,
          // The only contact on a brand-new account is necessarily the primary.
          isPrimary: true,
          createdBy,
        })
        .returning();
    }

    // Link the new account back onto the lead it came from - without this,
    // the lead has no way to know a customer now exists for it (the reverse
    // FK on `customers.convertedFromLeadId` alone isn't enough for callers
    // that only look at the lead, e.g. the convert-to-opportunity gate).
    const [updatedLead] = await tx
      .update(leads)
      .set({ customerId: customer.id })
      .where(eq(leads.id, leadId))
      .returning();

    return { customer, contact, lead: updatedLead ?? lead };
  });
}

/* ------------------------------------------------------------------ */
/* Bank details                                                        */
/* ------------------------------------------------------------------ */

function notDeletedBank() {
  return isNull(customerBankDetails.deletedAt);
}

export async function listBankDetails(tenantId: string, customerId: string) {
  await getCustomerById(tenantId, customerId); // tenant + existence check
  return db
    .select()
    .from(customerBankDetails)
    .where(and(eq(customerBankDetails.tenantId, tenantId), eq(customerBankDetails.customerId, customerId), notDeletedBank()))
    .orderBy(desc(customerBankDetails.isPrimary), asc(customerBankDetails.createdAt));
}

async function getBankDetailById(tenantId: string, id: string) {
  const row = await db.query.customerBankDetails.findFirst({
    where: and(eq(customerBankDetails.id, id), eq(customerBankDetails.tenantId, tenantId), notDeletedBank()),
  });
  if (!row) throw new NotFoundError('Bank detail');
  return row;
}

async function demoteOtherPrimaryBanks(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  tenantId: string,
  customerId: string,
  keepId?: string,
) {
  const conditions: SQL[] = [eq(customerBankDetails.tenantId, tenantId), eq(customerBankDetails.customerId, customerId), eq(customerBankDetails.isPrimary, true)];
  if (keepId) conditions.push(ne(customerBankDetails.id, keepId));
  await tx.update(customerBankDetails).set({ isPrimary: false, updatedAt: new Date() }).where(and(...conditions));
}

export async function createBankDetail(tenantId: string, input: CreateBankDetailInput, createdBy: string) {
  await getCustomerById(tenantId, input.customerId);

  return db.transaction(async (tx) => {
    const existingCount = (await tx.select({ total: count() }).from(customerBankDetails).where(and(eq(customerBankDetails.customerId, input.customerId), notDeletedBank())))[0]?.total ?? 0;
    const isPrimary = input.isPrimary || existingCount === 0;
    if (isPrimary) await demoteOtherPrimaryBanks(tx, tenantId, input.customerId);

    const [row] = await tx.insert(customerBankDetails).values({ ...input, isPrimary, tenantId, createdBy }).returning();
    return row!;
  });
}

export async function updateBankDetail(tenantId: string, id: string, input: UpdateBankDetailInput, updatedBy: string) {
  const existing = await getBankDetailById(tenantId, id);

  return db.transaction(async (tx) => {
    if (input.isPrimary === true) await demoteOtherPrimaryBanks(tx, tenantId, existing.customerId, id);
    if (input.isPrimary === false && existing.isPrimary) {
      throw new ConflictError('Set another bank account as primary first.');
    }

    const [updated] = await tx
      .update(customerBankDetails)
      .set({ ...input, updatedBy, updatedAt: new Date() })
      .where(and(eq(customerBankDetails.id, id), eq(customerBankDetails.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  });
}

export async function deleteBankDetail(tenantId: string, id: string, deletedBy: string) {
  const existing = await getBankDetailById(tenantId, id);
  await db
    .update(customerBankDetails)
    .set({ deletedAt: new Date(), isPrimary: false, updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(customerBankDetails.id, id), eq(customerBankDetails.tenantId, tenantId)));
  return existing;
}

/** Keeps the last 4 digits, masks the rest — the shape shown to a viewer without CUSTOMER_BANK_MANAGE. */
export function maskAccountNumber(accountNumber: string): string {
  if (accountNumber.length <= 4) return '••••';
  return '•'.repeat(accountNumber.length - 4) + accountNumber.slice(-4);
}
