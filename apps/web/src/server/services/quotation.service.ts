import { and, asc, count, desc, eq, ilike, isNull } from 'drizzle-orm';
import type {
  ConvertQuotationInput,
  CreateQuotationInput,
  QuotationListQuery,
  UpdateQuotationInput,
} from '@pon/shared';
import {
  db,
  products,
  purchaseOrderItems,
  purchaseOrders,
  rfqSuppliers,
  rfqs,
  suppliers,
  supplierQuotationItems,
  supplierQuotations,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber } from './number-series.service';
import { recalculatePurchaseOrderTotals, requiredApprovalLevels } from './purchase-order.service';
import { refreshRfqResponseStatus } from './rfq.service';

function notDeleted() {
  return isNull(supplierQuotations.deletedAt);
}

const MONEY = 2;
const QTY = 4;

export async function listQuotations(tenantId: string, query: QuotationListQuery) {
  const conditions = [eq(supplierQuotations.tenantId, tenantId), notDeleted()];
  if (query.search) conditions.push(ilike(supplierQuotations.quotationNumber, `%${query.search}%`));
  if (query.status) conditions.push(eq(supplierQuotations.status, query.status));
  if (query.supplierId) conditions.push(eq(supplierQuotations.supplierId, query.supplierId));
  if (query.rfqId) conditions.push(eq(supplierQuotations.rfqId, query.rfqId));
  const where = and(...conditions);

  const sortColumn = {
    quotationNumber: supplierQuotations.quotationNumber,
    quotationDate: supplierQuotations.quotationDate,
    grandTotal: supplierQuotations.grandTotal,
    status: supplierQuotations.status,
    createdAt: supplierQuotations.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: supplierQuotations.id,
        quotationNumber: supplierQuotations.quotationNumber,
        quotationDate: supplierQuotations.quotationDate,
        supplierId: supplierQuotations.supplierId,
        supplierName: suppliers.supplierName,
        rfqId: supplierQuotations.rfqId,
        rfqNumber: rfqs.rfqNumber,
        currency: supplierQuotations.currency,
        grandTotal: supplierQuotations.grandTotal,
        deliveryDays: supplierQuotations.deliveryDays,
        validUntil: supplierQuotations.validUntil,
        status: supplierQuotations.status,
        createdAt: supplierQuotations.createdAt,
      })
      .from(supplierQuotations)
      .innerJoin(suppliers, eq(suppliers.id, supplierQuotations.supplierId))
      .leftJoin(rfqs, eq(rfqs.id, supplierQuotations.rfqId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(supplierQuotations).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getQuotationById(tenantId: string, id: string) {
  const quotation = await db.query.supplierQuotations.findFirst({
    where: and(eq(supplierQuotations.id, id), eq(supplierQuotations.tenantId, tenantId), notDeleted()),
  });
  if (!quotation) throw new NotFoundError('Supplier quotation');

  const items = await db
    .select({
      id: supplierQuotationItems.id,
      lineNumber: supplierQuotationItems.lineNumber,
      productId: supplierQuotationItems.productId,
      productName: products.productName,
      sku: products.sku,
      description: supplierQuotationItems.description,
      quantity: supplierQuotationItems.quantity,
      uomId: supplierQuotationItems.uomId,
      unitRate: supplierQuotationItems.unitRate,
      discountPercent: supplierQuotationItems.discountPercent,
      discountAmount: supplierQuotationItems.discountAmount,
      taxPercent: supplierQuotationItems.taxPercent,
      taxAmount: supplierQuotationItems.taxAmount,
      freight: supplierQuotationItems.freight,
      lineTotal: supplierQuotationItems.lineTotal,
    })
    .from(supplierQuotationItems)
    .innerJoin(products, eq(products.id, supplierQuotationItems.productId))
    .where(and(eq(supplierQuotationItems.supplierQuotationId, id), eq(supplierQuotationItems.tenantId, tenantId)))
    .orderBy(asc(supplierQuotationItems.lineNumber));

  return { ...quotation, items };
}

export async function createQuotation(tenantId: string, input: CreateQuotationInput, createdBy: string) {
  // Quotation money uses the same server-authoritative engine as a PO.
  const totals = recalculatePurchaseOrderTotals(input.items, input.otherCharges);

  return db.transaction(async (tx) => {
    const quotationNumber = await nextDocumentNumber(tx, tenantId, 'SUPPLIER_QUOTATION');

    const [quotation] = await tx
      .insert(supplierQuotations)
      .values({
        tenantId,
        quotationNumber,
        quotationDate: input.quotationDate,
        supplierId: input.supplierId,
        rfqId: input.rfqId,
        supplierReference: input.supplierReference,
        validUntil: input.validUntil,
        currency: input.currency,
        paymentTerms: input.paymentTerms,
        deliveryTerms: input.deliveryTerms,
        deliveryDays: input.deliveryDays,
        remarks: input.remarks,
        grossAmount: totals.grossAmount.toFixed(MONEY),
        discountAmount: totals.discountAmount.toFixed(MONEY),
        taxableAmount: totals.taxableAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        freightAmount: totals.freightAmount.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        status: 'RECEIVED',
        createdBy,
      })
      .returning();

    if (!quotation) throw new Error('Failed to create supplier quotation');

    await tx.insert(supplierQuotationItems).values(
      input.items.map((item, index) => ({
        tenantId,
        supplierQuotationId: quotation.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        quantity: item.quantity.toFixed(QTY),
        uomId: item.uomId,
        unitRate: item.unitRate.toFixed(MONEY),
        discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
        discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
        taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
        taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
        freight: totals.lines[index]!.freight.toFixed(MONEY),
        lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
      })),
    );

    // Mark this supplier as having responded, then re-derive the RFQ's state.
    if (input.rfqId) {
      await tx
        .update(rfqSuppliers)
        .set({ respondedAt: new Date() })
        .where(
          and(
            eq(rfqSuppliers.rfqId, input.rfqId),
            eq(rfqSuppliers.supplierId, input.supplierId),
            eq(rfqSuppliers.tenantId, tenantId),
          ),
        );
      await refreshRfqResponseStatus(tx as unknown as typeof db, tenantId, input.rfqId);
    }

    return quotation;
  });
}

export async function updateQuotation(tenantId: string, id: string, input: UpdateQuotationInput, updatedBy: string) {
  const existing = await getQuotationById(tenantId, id);
  if (existing.status === 'CONVERTED_TO_PO') {
    throw new ConflictError('This quotation has already been converted to a purchase order');
  }

  return db.transaction(async (tx) => {
    const totals = input.items
      ? recalculatePurchaseOrderTotals(input.items, input.otherCharges ?? Number(existing.otherCharges))
      : null;

    if (input.items && totals) {
      await tx
        .delete(supplierQuotationItems)
        .where(and(eq(supplierQuotationItems.supplierQuotationId, id), eq(supplierQuotationItems.tenantId, tenantId)));
      await tx.insert(supplierQuotationItems).values(
        input.items.map((item, index) => ({
          tenantId,
          supplierQuotationId: id,
          lineNumber: index + 1,
          productId: item.productId,
          description: item.description,
          quantity: item.quantity.toFixed(QTY),
          uomId: item.uomId,
          unitRate: item.unitRate.toFixed(MONEY),
          discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
          discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
          taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
          taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
          freight: totals.lines[index]!.freight.toFixed(MONEY),
          lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
        })),
      );
    }

    const [updated] = await tx
      .update(supplierQuotations)
      .set({
        quotationDate: input.quotationDate,
        supplierReference: input.supplierReference,
        validUntil: input.validUntil,
        currency: input.currency,
        paymentTerms: input.paymentTerms,
        deliveryTerms: input.deliveryTerms,
        deliveryDays: input.deliveryDays,
        remarks: input.remarks,
        ...(totals
          ? {
              grossAmount: totals.grossAmount.toFixed(MONEY),
              discountAmount: totals.discountAmount.toFixed(MONEY),
              taxableAmount: totals.taxableAmount.toFixed(MONEY),
              taxAmount: totals.taxAmount.toFixed(MONEY),
              freightAmount: totals.freightAmount.toFixed(MONEY),
              otherCharges: totals.otherCharges.toFixed(MONEY),
              roundOff: totals.roundOff.toFixed(MONEY),
              grandTotal: totals.grandTotal.toFixed(MONEY),
            }
          : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(supplierQuotations.id, id), eq(supplierQuotations.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export interface ComparisonCell {
  quotationId: string;
  supplierId: string;
  unitRate: number;
  discountAmount: number;
  taxAmount: number;
  freight: number;
  lineTotal: number;
}

/**
 * Builds the side-by-side comparison matrix for one RFQ (spec §8).
 *
 * "Best" is decided on **line total**, not headline unit rate — a lower rate
 * with heavier freight or tax can cost more, and picking on rate alone would
 * mislead. Ties report the first supplier encountered and are flagged so the
 * UI can say so rather than implying a clear winner.
 */
export async function compareQuotations(tenantId: string, rfqId: string) {
  const rfq = await db.query.rfqs.findFirst({
    where: and(eq(rfqs.id, rfqId), eq(rfqs.tenantId, tenantId), isNull(rfqs.deletedAt)),
  });
  if (!rfq) throw new NotFoundError('RFQ');

  const quotations = await db
    .select({
      id: supplierQuotations.id,
      quotationNumber: supplierQuotations.quotationNumber,
      supplierId: supplierQuotations.supplierId,
      supplierName: suppliers.supplierName,
      currency: supplierQuotations.currency,
      grandTotal: supplierQuotations.grandTotal,
      deliveryDays: supplierQuotations.deliveryDays,
      paymentTerms: supplierQuotations.paymentTerms,
      validUntil: supplierQuotations.validUntil,
      status: supplierQuotations.status,
    })
    .from(supplierQuotations)
    .innerJoin(suppliers, eq(suppliers.id, supplierQuotations.supplierId))
    .where(and(eq(supplierQuotations.rfqId, rfqId), eq(supplierQuotations.tenantId, tenantId), notDeleted()))
    .orderBy(asc(supplierQuotations.grandTotal));

  if (quotations.length === 0) {
    return { rfq: { id: rfq.id, rfqNumber: rfq.rfqNumber, status: rfq.status }, quotations: [], rows: [], bestOverall: null };
  }

  const quotationIds = quotations.map((q) => q.id);
  const allLines = await db
    .select({
      quotationId: supplierQuotationItems.supplierQuotationId,
      productId: supplierQuotationItems.productId,
      productName: products.productName,
      sku: products.sku,
      quantity: supplierQuotationItems.quantity,
      unitRate: supplierQuotationItems.unitRate,
      discountAmount: supplierQuotationItems.discountAmount,
      taxAmount: supplierQuotationItems.taxAmount,
      freight: supplierQuotationItems.freight,
      lineTotal: supplierQuotationItems.lineTotal,
    })
    .from(supplierQuotationItems)
    .innerJoin(products, eq(products.id, supplierQuotationItems.productId))
    .where(and(eq(supplierQuotationItems.tenantId, tenantId)));

  const relevant = allLines.filter((l) => quotationIds.includes(l.quotationId));

  // One row per product, one cell per supplier that quoted it.
  const byProduct = new Map<string, { productId: string; productName: string; sku: string; quantity: number; cells: ComparisonCell[] }>();
  for (const line of relevant) {
    const quotation = quotations.find((q) => q.id === line.quotationId);
    if (!quotation) continue;

    let row = byProduct.get(line.productId);
    if (!row) {
      row = {
        productId: line.productId,
        productName: line.productName,
        sku: line.sku,
        quantity: Number(line.quantity),
        cells: [],
      };
      byProduct.set(line.productId, row);
    }
    row.cells.push({
      quotationId: line.quotationId,
      supplierId: quotation.supplierId,
      unitRate: Number(line.unitRate),
      discountAmount: Number(line.discountAmount),
      taxAmount: Number(line.taxAmount),
      freight: Number(line.freight),
      lineTotal: Number(line.lineTotal),
    });
  }

  const rows = [...byProduct.values()].map((row) => {
    const cheapest = row.cells.reduce<ComparisonCell | null>(
      (best, cell) => (best === null || cell.lineTotal < best.lineTotal ? cell : best),
      null,
    );
    const tied = cheapest ? row.cells.filter((c) => c.lineTotal === cheapest.lineTotal).length > 1 : false;
    return {
      ...row,
      bestQuotationId: cheapest?.quotationId ?? null,
      bestSupplierId: cheapest?.supplierId ?? null,
      bestLineTotal: cheapest?.lineTotal ?? null,
      tied,
    };
  });

  const cheapestOverall = quotations.reduce<(typeof quotations)[number] | null>(
    (best, q) => (best === null || Number(q.grandTotal) < Number(best.grandTotal) ? q : best),
    null,
  );
  const overallTied =
    cheapestOverall !== null &&
    quotations.filter((q) => Number(q.grandTotal) === Number(cheapestOverall.grandTotal)).length > 1;

  return {
    rfq: { id: rfq.id, rfqNumber: rfq.rfqNumber, status: rfq.status },
    quotations,
    rows,
    bestOverall: cheapestOverall ? { quotationId: cheapestOverall.id, supplierId: cheapestOverall.supplierId, grandTotal: Number(cheapestOverall.grandTotal), tied: overallTied } : null,
  };
}

/** Marks the chosen quotation SELECTED and every sibling on the same RFQ REJECTED. */
export async function selectQuotation(tenantId: string, id: string, userId: string) {
  const existing = await getQuotationById(tenantId, id);
  if (existing.status === 'CONVERTED_TO_PO') {
    throw new ConflictError('This quotation has already been converted to a purchase order');
  }

  return db.transaction(async (tx) => {
    if (existing.rfqId) {
      await tx
        .update(supplierQuotations)
        .set({ status: 'REJECTED', updatedBy: userId, updatedAt: new Date() })
        .where(
          and(
            eq(supplierQuotations.rfqId, existing.rfqId),
            eq(supplierQuotations.tenantId, tenantId),
            eq(supplierQuotations.status, 'RECEIVED'),
          ),
        );
    }

    const [updated] = await tx
      .update(supplierQuotations)
      .set({ status: 'SELECTED', selectedAt: new Date(), selectedById: userId, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(supplierQuotations.id, id), eq(supplierQuotations.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

/**
 * Turns a quotation into a draft purchase order, carrying the agreed prices
 * across verbatim and recomputing every total from them server-side.
 */
export async function convertQuotationToPurchaseOrder(
  tenantId: string,
  id: string,
  input: ConvertQuotationInput,
  userId: string,
) {
  const quotation = await getQuotationById(tenantId, id);
  if (quotation.status === 'CONVERTED_TO_PO') {
    throw new ConflictError('This quotation has already been converted to a purchase order');
  }
  if (quotation.items.length === 0) {
    throw new ConflictError('This quotation has no lines to order');
  }

  const orderItems = quotation.items.map((item) => ({
    productId: item.productId,
    description: item.description ?? undefined,
    quantity: Number(item.quantity),
    uomId: item.uomId ?? undefined,
    unitRate: Number(item.unitRate),
    discountPercent: Number(item.discountPercent),
    taxPercent: Number(item.taxPercent),
    freight: Number(item.freight),
  }));
  const totals = recalculatePurchaseOrderTotals(orderItems, Number(quotation.otherCharges));

  return db.transaction(async (tx) => {
    const poNumber = await nextDocumentNumber(tx, tenantId, 'PURCHASE_ORDER');

    const [order] = await tx
      .insert(purchaseOrders)
      .values({
        tenantId,
        poNumber,
        poDate: input.poDate,
        supplierId: quotation.supplierId,
        warehouseId: input.warehouseId,
        buyerId: userId,
        currency: quotation.currency,
        paymentTerms: quotation.paymentTerms,
        deliveryTerms: quotation.deliveryTerms,
        expectedDeliveryDate: input.expectedDeliveryDate,
        referenceRfqId: quotation.rfqId,
        sourceQuotationId: quotation.id,
        grossAmount: totals.grossAmount.toFixed(MONEY),
        discountAmount: totals.discountAmount.toFixed(MONEY),
        taxableAmount: totals.taxableAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        freightAmount: totals.freightAmount.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
        status: 'DRAFT',
        remarks: input.remarks,
        createdBy: userId,
      })
      .returning();

    if (!order) throw new Error('Failed to create purchase order from quotation');

    await tx.insert(purchaseOrderItems).values(
      orderItems.map((item, index) => ({
        tenantId,
        purchaseOrderId: order.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        quantity: item.quantity.toFixed(QTY),
        uomId: item.uomId,
        unitRate: item.unitRate.toFixed(MONEY),
        discountPercent: item.discountPercent.toFixed(MONEY),
        discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
        taxPercent: item.taxPercent.toFixed(MONEY),
        taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
        freight: totals.lines[index]!.freight.toFixed(MONEY),
        lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
      })),
    );

    await tx
      .update(supplierQuotations)
      .set({
        status: 'CONVERTED_TO_PO',
        convertedPurchaseOrderId: order.id,
        selectedAt: quotation.selectedAt ?? new Date(),
        selectedById: quotation.selectedById ?? userId,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(supplierQuotations.id, id), eq(supplierQuotations.tenantId, tenantId)));

    // Sourcing is done once an order exists.
    if (quotation.rfqId) {
      await tx
        .update(rfqs)
        .set({ status: 'CLOSED', closedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
        .where(and(eq(rfqs.id, quotation.rfqId), eq(rfqs.tenantId, tenantId)));
    }

    return order;
  });
}

export async function deleteQuotation(tenantId: string, id: string, deletedBy: string) {
  const existing = await getQuotationById(tenantId, id);
  if (existing.status === 'CONVERTED_TO_PO') {
    throw new ConflictError('A quotation that became a purchase order cannot be deleted');
  }
  await db
    .update(supplierQuotations)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(supplierQuotations.id, id), eq(supplierQuotations.tenantId, tenantId)));
  return existing;
}
