import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  contacts,
  currencies,
  customerDivisions,
  customers,
  db,
  opportunities,
  paymentTermsMaster,
  products,
  taxGroups,
  territories as territoriesTable,
  salesTeams,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

interface SalesReferenceInput {
  customerId?: string;
  divisionId?: string | null;
  contactId?: string | null;
  opportunityId?: string | null;
  salesTeamId?: string | null;
  territoryId?: string | null;
  currencyId?: string | null;
  paymentTermId?: string | null;
}

/**
 * FK existence + same-tenant + active checks per spec §11, shared by
 * quotation.service.ts and sale-order.service.ts. Every field is optional
 * here because update payloads are partial — only what's present gets
 * checked, against the caller's own already-merged (existing + input) view.
 */
export async function assertSalesReferencesValid(tenantId: string, input: SalesReferenceInput): Promise<void> {
  if (input.customerId) {
    const customer = await db.query.customers.findFirst({
      where: and(eq(customers.id, input.customerId), eq(customers.tenantId, tenantId)),
    });
    if (!customer) throw new NotFoundError('Customer');
    if (customer.status !== 'ACTIVE') throw new ConflictError(`Customer "${customer.customerName}" is not active`);
  }

  if (input.divisionId) {
    const division = await db.query.customerDivisions.findFirst({
      where: and(eq(customerDivisions.id, input.divisionId), eq(customerDivisions.tenantId, tenantId)),
    });
    if (!division) throw new NotFoundError('Customer division');
    if (input.customerId && division.customerId !== input.customerId) {
      throw new ConflictError('The selected division does not belong to the selected customer');
    }
    if (!division.isActive) throw new ConflictError(`Division "${division.divisionName}" is not active`);
  }

  if (input.contactId) {
    const contact = await db.query.contacts.findFirst({
      where: and(eq(contacts.id, input.contactId), eq(contacts.tenantId, tenantId)),
    });
    if (!contact) throw new NotFoundError('Contact');
    if (input.customerId && contact.customerId !== input.customerId) {
      throw new ConflictError('The selected contact does not belong to the selected customer');
    }
  }

  if (input.opportunityId) {
    const opportunity = await db.query.opportunities.findFirst({
      where: and(eq(opportunities.id, input.opportunityId), eq(opportunities.tenantId, tenantId)),
    });
    if (!opportunity) throw new NotFoundError('Opportunity');
  }

  if (input.salesTeamId) {
    const team = await db.query.salesTeams.findFirst({ where: and(eq(salesTeams.id, input.salesTeamId), eq(salesTeams.tenantId, tenantId)) });
    if (!team) throw new NotFoundError('Sales team');
  }

  if (input.territoryId) {
    const territory = await db.query.territories.findFirst({
      where: and(eq(territoriesTable.id, input.territoryId), eq(territoriesTable.tenantId, tenantId)),
    });
    if (!territory) throw new NotFoundError('Territory');
  }

  if (input.currencyId) {
    const currency = await db.query.currencies.findFirst({ where: and(eq(currencies.id, input.currencyId), eq(currencies.tenantId, tenantId)) });
    if (!currency) throw new NotFoundError('Currency');
  }

  if (input.paymentTermId) {
    const term = await db.query.paymentTermsMaster.findFirst({
      where: and(eq(paymentTermsMaster.id, input.paymentTermId), eq(paymentTermsMaster.tenantId, tenantId)),
    });
    if (!term) throw new NotFoundError('Payment term');
  }
}

interface SalesLineReferenceInput {
  productId: string;
  taxGroupId?: string | null;
}

/**
 * Line-level checks per spec §11: every product exists/active/same-tenant,
 * every referenced tax group exists/same-tenant, and no two lines name the
 * same product (a duplicate is almost always a mis-click, not intent — the
 * spec asks this be caught, not silently summed).
 */
export async function assertSalesLinesValid(tenantId: string, items: SalesLineReferenceInput[]): Promise<void> {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.productId)) {
      const product = await db.query.products.findFirst({ where: eq(products.id, item.productId), columns: { productName: true } });
      throw new ConflictError(`"${product?.productName ?? 'This product'}" appears on more than one line — combine them into one`);
    }
    seen.add(item.productId);
  }

  const productIds = [...seen];
  const foundProducts = await db.query.products.findMany({
    where: and(eq(products.tenantId, tenantId), inArray(products.id, productIds), isNull(products.deletedAt)),
    columns: { id: true, productName: true, isActive: true },
  });
  const productById = new Map(foundProducts.map((p) => [p.id, p]));
  for (const id of productIds) {
    const product = productById.get(id);
    if (!product) throw new NotFoundError('Product');
    if (!product.isActive) throw new ConflictError(`Product "${product.productName}" is not active`);
  }

  const taxGroupIds = [...new Set(items.map((i) => i.taxGroupId).filter((id): id is string => !!id))];
  if (taxGroupIds.length > 0) {
    const foundTaxGroups = await db.query.taxGroups.findMany({
      where: and(eq(taxGroups.tenantId, tenantId), inArray(taxGroups.id, taxGroupIds)),
      columns: { id: true },
    });
    const taxGroupIdSet = new Set(foundTaxGroups.map((t) => t.id));
    for (const id of taxGroupIds) {
      if (!taxGroupIdSet.has(id)) throw new NotFoundError('Tax group');
    }
  }
}
