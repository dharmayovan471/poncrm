import { and, asc, count, desc, eq, gte, ilike, isNull, lte } from 'drizzle-orm';
import type { CreateRfqInput, RfqListQuery, UpdateRfqInput } from '@pon/shared';
import {
  db,
  products,
  purchaseRequisitionItems,
  rfqItems,
  rfqSuppliers,
  rfqs,
  suppliers,
  supplierQuotations,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber } from './number-series.service';
import { markRequisitionSourced } from './requisition.service';

function notDeleted() {
  return isNull(rfqs.deletedAt);
}

const QTY = 4;

export async function listRfqs(tenantId: string, query: RfqListQuery) {
  const conditions = [eq(rfqs.tenantId, tenantId), notDeleted()];
  if (query.search) conditions.push(ilike(rfqs.rfqNumber, `%${query.search}%`));
  if (query.status) conditions.push(eq(rfqs.status, query.status));
  if (query.dateFrom) conditions.push(gte(rfqs.rfqDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(rfqs.rfqDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    rfqNumber: rfqs.rfqNumber,
    rfqDate: rfqs.rfqDate,
    status: rfqs.status,
    createdAt: rfqs.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [rows, totalRows] = await Promise.all([
    db.select().from(rfqs).where(where).orderBy(orderBy).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(rfqs).where(where),
  ]);

  // Supplier / response counts drive the list's "3 of 5 responded" column.
  const enriched = await Promise.all(
    rows.map(async (rfq) => {
      const invited = await db
        .select({ supplierId: rfqSuppliers.supplierId, respondedAt: rfqSuppliers.respondedAt })
        .from(rfqSuppliers)
        .where(and(eq(rfqSuppliers.rfqId, rfq.id), eq(rfqSuppliers.tenantId, tenantId)));
      return {
        ...rfq,
        supplierCount: invited.length,
        respondedCount: invited.filter((s) => s.respondedAt !== null).length,
      };
    }),
  );

  const total = totalRows[0]?.total ?? 0;
  return { items: enriched, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getRfqById(tenantId: string, id: string) {
  const rfq = await db.query.rfqs.findFirst({
    where: and(eq(rfqs.id, id), eq(rfqs.tenantId, tenantId), notDeleted()),
  });
  if (!rfq) throw new NotFoundError('RFQ');

  const [items, invitedSuppliers, quotations] = await Promise.all([
    db
      .select({
        id: rfqItems.id,
        lineNumber: rfqItems.lineNumber,
        productId: rfqItems.productId,
        productName: products.productName,
        sku: products.sku,
        description: rfqItems.description,
        requestedQuantity: rfqItems.requestedQuantity,
        uomId: rfqItems.uomId,
      })
      .from(rfqItems)
      .innerJoin(products, eq(products.id, rfqItems.productId))
      .where(and(eq(rfqItems.rfqId, id), eq(rfqItems.tenantId, tenantId)))
      .orderBy(asc(rfqItems.lineNumber)),
    db
      .select({
        id: rfqSuppliers.id,
        supplierId: rfqSuppliers.supplierId,
        supplierName: suppliers.supplierName,
        supplierCode: suppliers.supplierCode,
        sentAt: rfqSuppliers.sentAt,
        respondedAt: rfqSuppliers.respondedAt,
      })
      .from(rfqSuppliers)
      .innerJoin(suppliers, eq(suppliers.id, rfqSuppliers.supplierId))
      .where(and(eq(rfqSuppliers.rfqId, id), eq(rfqSuppliers.tenantId, tenantId))),
    db
      .select({
        id: supplierQuotations.id,
        quotationNumber: supplierQuotations.quotationNumber,
        supplierId: supplierQuotations.supplierId,
        supplierName: suppliers.supplierName,
        grandTotal: supplierQuotations.grandTotal,
        deliveryDays: supplierQuotations.deliveryDays,
        status: supplierQuotations.status,
      })
      .from(supplierQuotations)
      .innerJoin(suppliers, eq(suppliers.id, supplierQuotations.supplierId))
      .where(and(eq(supplierQuotations.rfqId, id), eq(supplierQuotations.tenantId, tenantId), isNull(supplierQuotations.deletedAt))),
  ]);

  return { ...rfq, items, suppliers: invitedSuppliers, quotations };
}

export async function createRfq(tenantId: string, input: CreateRfqInput, createdBy: string) {
  return db.transaction(async (tx) => {
    const rfqNumber = await nextDocumentNumber(tx, tenantId, 'RFQ');

    const [rfq] = await tx
      .insert(rfqs)
      .values({
        tenantId,
        rfqNumber,
        rfqDate: input.rfqDate,
        purchaseRequisitionId: input.purchaseRequisitionId,
        requiredDate: input.requiredDate,
        buyerId: createdBy,
        currency: input.currency,
        terms: input.terms,
        remarks: input.remarks,
        status: 'DRAFT',
        createdBy,
      })
      .returning();

    if (!rfq) throw new Error('Failed to create RFQ');

    await tx.insert(rfqItems).values(
      input.items.map((item, index) => ({
        tenantId,
        rfqId: rfq.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        requestedQuantity: item.requestedQuantity.toFixed(QTY),
        uomId: item.uomId,
      })),
    );

    // De-duplicated: the unique index would reject a repeated supplier anyway.
    const uniqueSupplierIds = [...new Set(input.supplierIds)];
    await tx.insert(rfqSuppliers).values(
      uniqueSupplierIds.map((supplierId) => ({ tenantId, rfqId: rfq.id, supplierId })),
    );

    if (input.purchaseRequisitionId) {
      await markRequisitionSourced(tenantId, input.purchaseRequisitionId, createdBy);
    }

    return rfq;
  });
}

export async function updateRfq(tenantId: string, id: string, input: UpdateRfqInput, updatedBy: string) {
  const existing = await getRfqById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`An RFQ in status ${existing.status} can no longer be edited`);
  }

  return db.transaction(async (tx) => {
    if (input.items) {
      await tx.delete(rfqItems).where(and(eq(rfqItems.rfqId, id), eq(rfqItems.tenantId, tenantId)));
      await tx.insert(rfqItems).values(
        input.items.map((item, index) => ({
          tenantId,
          rfqId: id,
          lineNumber: index + 1,
          productId: item.productId,
          description: item.description,
          requestedQuantity: item.requestedQuantity.toFixed(QTY),
          uomId: item.uomId,
        })),
      );
    }

    if (input.supplierIds) {
      await tx.delete(rfqSuppliers).where(and(eq(rfqSuppliers.rfqId, id), eq(rfqSuppliers.tenantId, tenantId)));
      await tx.insert(rfqSuppliers).values(
        [...new Set(input.supplierIds)].map((supplierId) => ({ tenantId, rfqId: id, supplierId })),
      );
    }

    const [updated] = await tx
      .update(rfqs)
      .set({
        rfqDate: input.rfqDate,
        requiredDate: input.requiredDate,
        currency: input.currency,
        terms: input.terms,
        remarks: input.remarks,
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(rfqs.id, id), eq(rfqs.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

/**
 * Issues the RFQ to its suppliers. Email delivery is not built yet — this
 * records the issue so responses can be tracked against it, and the UI says
 * so plainly rather than implying a message was sent.
 */
export async function sendRfq(tenantId: string, id: string, updatedBy: string) {
  const existing = await getRfqById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a draft RFQ can be issued (current status: ${existing.status})`);
  }
  if (existing.suppliers.length === 0) {
    throw new ConflictError('Add at least one supplier before issuing this RFQ');
  }

  return db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .update(rfqSuppliers)
      .set({ sentAt: now })
      .where(and(eq(rfqSuppliers.rfqId, id), eq(rfqSuppliers.tenantId, tenantId)));

    const [updated] = await tx
      .update(rfqs)
      .set({ status: 'SENT', sentAt: now, updatedBy, updatedAt: new Date() })
      .where(and(eq(rfqs.id, id), eq(rfqs.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function closeRfq(tenantId: string, id: string, updatedBy: string) {
  const existing = await getRfqById(tenantId, id);
  if (existing.status === 'CLOSED' || existing.status === 'CANCELLED') {
    throw new ConflictError(`This RFQ is already ${existing.status.toLowerCase()}`);
  }

  const [updated] = await db
    .update(rfqs)
    .set({ status: 'CLOSED', closedAt: new Date(), updatedBy, updatedAt: new Date() })
    .where(and(eq(rfqs.id, id), eq(rfqs.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteRfq(tenantId: string, id: string, deletedBy: string) {
  const existing = await getRfqById(tenantId, id);
  if (existing.status !== 'DRAFT') throw new ConflictError('Only a draft RFQ can be deleted');
  await db
    .update(rfqs)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(rfqs.id, id), eq(rfqs.tenantId, tenantId)));
  return existing;
}

/** Requisition lines pre-loaded into a new RFQ. */
export async function getRequisitionLinesForRfq(tenantId: string, requisitionId: string) {
  return db
    .select({
      productId: purchaseRequisitionItems.productId,
      productName: products.productName,
      sku: products.sku,
      description: purchaseRequisitionItems.description,
      requestedQuantity: purchaseRequisitionItems.requestedQuantity,
      uomId: purchaseRequisitionItems.uomId,
    })
    .from(purchaseRequisitionItems)
    .innerJoin(products, eq(products.id, purchaseRequisitionItems.productId))
    .where(
      and(
        eq(purchaseRequisitionItems.purchaseRequisitionId, requisitionId),
        eq(purchaseRequisitionItems.tenantId, tenantId),
      ),
    )
    .orderBy(asc(purchaseRequisitionItems.lineNumber));
}

/** Advances an RFQ's response state as quotations arrive. */
export async function refreshRfqResponseStatus(tx: typeof db, tenantId: string, rfqId: string) {
  const invited = await tx
    .select({ respondedAt: rfqSuppliers.respondedAt })
    .from(rfqSuppliers)
    .where(and(eq(rfqSuppliers.rfqId, rfqId), eq(rfqSuppliers.tenantId, tenantId)));

  if (invited.length === 0) return;
  const responded = invited.filter((s) => s.respondedAt !== null).length;
  const status = responded === 0 ? 'SENT' : responded < invited.length ? 'PARTIALLY_RESPONDED' : 'RESPONDED';

  await tx
    .update(rfqs)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(rfqs.id, rfqId), eq(rfqs.tenantId, tenantId)));
}