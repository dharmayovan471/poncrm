import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or } from 'drizzle-orm';
import { SALES_QUOTATION_EDITABLE_STATUSES, type CreateSalesQuotationInput, type SalesQuotationListQuery, type UpdateSalesQuotationInput } from '@pon/shared';
import { customerDivisions, customers, db, products, quotationItems, quotations } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { recalculateSalesTotals } from './sales-calc.service';
import { assertSalesLinesValid, assertSalesReferencesValid } from './sales-validation.service';

function notDeleted() {
  return isNull(quotations.deletedAt);
}

const MONEY = 2;
const QTY = 4;

export async function listSalesQuotations(tenantId: string, query: SalesQuotationListQuery) {
  const conditions = [eq(quotations.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(or(ilike(quotations.quotationNumber, `%${query.search}%`), ilike(customers.customerName, `%${query.search}%`))!);
  }
  if (query.status) conditions.push(eq(quotations.status, query.status));
  if (query.customerId) conditions.push(eq(quotations.customerId, query.customerId));
  if (query.dateFrom) conditions.push(gte(quotations.quotationDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(quotations.quotationDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    quotationNumber: quotations.quotationNumber,
    quotationDate: quotations.quotationDate,
    grandTotal: quotations.grandTotal,
    status: quotations.status,
    createdAt: quotations.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: quotations.id,
        quotationNumber: quotations.quotationNumber,
        quotationDate: quotations.quotationDate,
        validUntil: quotations.validUntil,
        customerId: quotations.customerId,
        customerName: customers.customerName,
        grandTotal: quotations.grandTotal,
        status: quotations.status,
        convertedToSaleOrderId: quotations.convertedToSaleOrderId,
        createdAt: quotations.createdAt,
      })
      .from(quotations)
      .innerJoin(customers, eq(customers.id, quotations.customerId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(quotations).innerJoin(customers, eq(customers.id, quotations.customerId)).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getSalesQuotationById(tenantId: string, id: string) {
  const quotation = await db.query.quotations.findFirst({
    where: and(eq(quotations.id, id), eq(quotations.tenantId, tenantId), notDeleted()),
  });
  if (!quotation) throw new NotFoundError('Quotation');

  const items = await db
    .select({
      id: quotationItems.id,
      lineNumber: quotationItems.lineNumber,
      productId: quotationItems.productId,
      productName: products.productName,
      sku: products.sku,
      description: quotationItems.description,
      quantity: quotationItems.quantity,
      uomId: quotationItems.uomId,
      unitRate: quotationItems.unitRate,
      discountPercent: quotationItems.discountPercent,
      discountAmount: quotationItems.discountAmount,
      taxGroupId: quotationItems.taxGroupId,
      taxPercent: quotationItems.taxPercent,
      taxAmount: quotationItems.taxAmount,
      lineTotal: quotationItems.lineTotal,
    })
    .from(quotationItems)
    .innerJoin(products, eq(products.id, quotationItems.productId))
    .where(and(eq(quotationItems.quotationId, id), eq(quotationItems.tenantId, tenantId)))
    .orderBy(asc(quotationItems.lineNumber));

  return { ...quotation, items };
}

export async function createSalesQuotation(tenantId: string, input: CreateSalesQuotationInput, createdBy: string) {
  await assertSalesReferencesValid(tenantId, input);
  await assertSalesLinesValid(tenantId, input.items);

  const totals = recalculateSalesTotals(input.items, input.orderDiscountPercent, input.shippingCharge, input.otherCharges);
  const customer = await db.query.customers.findFirst({ where: eq(customers.id, input.customerId), columns: { customerCode: true } });
  const division = input.divisionId
    ? await db.query.customerDivisions.findFirst({ where: eq(customerDivisions.id, input.divisionId), columns: { divisionCode: true } })
    : null;

  return db.transaction(async (tx) => {
    const quotationNumber = await allocateDocumentNumber(tx, tenantId, 'SALES_QUOTATION', {
      customerCode: customer?.customerCode,
      divisionCode: division?.divisionCode,
    });

    const [quotation] = await tx
      .insert(quotations)
      .values({
        tenantId,
        quotationNumber,
        quotationDate: input.quotationDate,
        validUntil: input.validUntil,
        customerId: input.customerId,
        divisionId: input.divisionId,
        contactId: input.contactId,
        opportunityId: input.opportunityId,
        quotationTypeId: input.quotationTypeId,
        salesTeamId: input.salesTeamId,
        territoryId: input.territoryId,
        currencyId: input.currencyId,
        paymentTermId: input.paymentTermId,
        subtotal: totals.subtotal.toFixed(MONEY),
        orderDiscountPercent: input.orderDiscountPercent.toFixed(MONEY),
        orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        shippingCharge: totals.shippingCharge.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        status: 'DRAFT',
        remarks: input.remarks,
        createdBy,
      })
      .returning();
    if (!quotation) throw new Error('Failed to create quotation');

    await tx.insert(quotationItems).values(
      input.items.map((item, index) => ({
        tenantId,
        quotationId: quotation.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        quantity: item.quantity.toFixed(QTY),
        uomId: item.uomId,
        unitRate: item.unitRate.toFixed(MONEY),
        discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
        discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
        taxGroupId: item.taxGroupId,
        taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
        taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
        lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
      })),
    );

    return quotation;
  });
}

export async function updateSalesQuotation(tenantId: string, id: string, input: UpdateSalesQuotationInput, updatedBy: string) {
  const existing = await getSalesQuotationById(tenantId, id);
  if (!(SALES_QUOTATION_EDITABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A quotation in status ${existing.status} can no longer be edited`);
  }
  await assertSalesReferencesValid(tenantId, { ...existing, ...input });
  if (input.items) await assertSalesLinesValid(tenantId, input.items);

  return db.transaction(async (tx) => {
    const items = input.items;
    const totals = items
      ? recalculateSalesTotals(
          items,
          input.orderDiscountPercent ?? Number(existing.orderDiscountPercent),
          input.shippingCharge ?? Number(existing.shippingCharge),
          input.otherCharges ?? Number(existing.otherCharges),
        )
      : null;

    if (items && totals) {
      await tx.delete(quotationItems).where(and(eq(quotationItems.quotationId, id), eq(quotationItems.tenantId, tenantId)));
      await tx.insert(quotationItems).values(
        items.map((item, index) => ({
          tenantId,
          quotationId: id,
          lineNumber: index + 1,
          productId: item.productId,
          description: item.description,
          quantity: item.quantity.toFixed(QTY),
          uomId: item.uomId,
          unitRate: item.unitRate.toFixed(MONEY),
          discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
          discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
          taxGroupId: item.taxGroupId,
          taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
          taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
          lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
        })),
      );
    }

    const [updated] = await tx
      .update(quotations)
      .set({
        quotationDate: input.quotationDate,
        validUntil: input.validUntil,
        customerId: input.customerId,
        divisionId: input.divisionId,
        contactId: input.contactId,
        opportunityId: input.opportunityId,
        quotationTypeId: input.quotationTypeId,
        salesTeamId: input.salesTeamId,
        territoryId: input.territoryId,
        currencyId: input.currencyId,
        paymentTermId: input.paymentTermId,
        remarks: input.remarks,
        ...(totals
          ? {
              subtotal: totals.subtotal.toFixed(MONEY),
              orderDiscountPercent: (input.orderDiscountPercent ?? Number(existing.orderDiscountPercent)).toFixed(MONEY),
              orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
              taxAmount: totals.taxAmount.toFixed(MONEY),
              shippingCharge: totals.shippingCharge.toFixed(MONEY),
              otherCharges: totals.otherCharges.toFixed(MONEY),
              roundOff: totals.roundOff.toFixed(MONEY),
              grandTotal: totals.grandTotal.toFixed(MONEY),
            }
          : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(quotations.id, id), eq(quotations.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function decideSalesQuotation(
  tenantId: string,
  id: string,
  status: 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED',
  updatedBy: string,
) {
  const existing = await getSalesQuotationById(tenantId, id);
  if (existing.status === 'CONVERTED') throw new ConflictError('A converted quotation cannot change status');

  const [updated] = await db
    .update(quotations)
    .set({ status, updatedBy, updatedAt: new Date() })
    .where(and(eq(quotations.id, id), eq(quotations.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteSalesQuotation(tenantId: string, id: string, deletedBy: string) {
  const existing = await getSalesQuotationById(tenantId, id);
  if (existing.status !== 'DRAFT') throw new ConflictError('Only a draft quotation can be deleted');

  await db
    .update(quotations)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(quotations.id, id), eq(quotations.tenantId, tenantId)));

  return existing;
}
