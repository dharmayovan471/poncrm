import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or } from 'drizzle-orm';
import {
  REQUISITION_EDITABLE_STATUSES,
  type CreateRequisitionInput,
  type DecideRequisitionInput,
  type RequisitionListQuery,
  type UpdateRequisitionInput,
} from '@pon/shared';
import { db, products, purchaseRequisitionItems, purchaseRequisitions } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber } from './number-series.service';

function notDeleted() {
  return isNull(purchaseRequisitions.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Requisition money is an estimate, but it is still derived server-side, never taken from the client. */
function computeEstimates(items: CreateRequisitionInput['items']) {
  const lines = items.map((item) => round2(item.requestedQuantity * (item.estimatedRate ?? 0)));
  return { lines, total: round2(lines.reduce((a, b) => a + b, 0)) };
}

export async function listRequisitions(tenantId: string, query: RequisitionListQuery) {
  const conditions = [eq(purchaseRequisitions.tenantId, tenantId), notDeleted()];
  if (query.search) conditions.push(ilike(purchaseRequisitions.prNumber, `%${query.search}%`));
  if (query.status) conditions.push(eq(purchaseRequisitions.status, query.status));
  if (query.priority) conditions.push(eq(purchaseRequisitions.priority, query.priority));
  if (query.dateFrom) conditions.push(gte(purchaseRequisitions.prDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(purchaseRequisitions.prDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    prNumber: purchaseRequisitions.prNumber,
    prDate: purchaseRequisitions.prDate,
    status: purchaseRequisitions.status,
    createdAt: purchaseRequisitions.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db.select().from(purchaseRequisitions).where(where).orderBy(orderBy).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(purchaseRequisitions).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getRequisitionById(tenantId: string, id: string) {
  const requisition = await db.query.purchaseRequisitions.findFirst({
    where: and(eq(purchaseRequisitions.id, id), eq(purchaseRequisitions.tenantId, tenantId), notDeleted()),
  });
  if (!requisition) throw new NotFoundError('Purchase requisition');

  const items = await db
    .select({
      id: purchaseRequisitionItems.id,
      lineNumber: purchaseRequisitionItems.lineNumber,
      productId: purchaseRequisitionItems.productId,
      productName: products.productName,
      sku: products.sku,
      description: purchaseRequisitionItems.description,
      requestedQuantity: purchaseRequisitionItems.requestedQuantity,
      uomId: purchaseRequisitionItems.uomId,
      requiredDate: purchaseRequisitionItems.requiredDate,
      estimatedRate: purchaseRequisitionItems.estimatedRate,
      estimatedAmount: purchaseRequisitionItems.estimatedAmount,
    })
    .from(purchaseRequisitionItems)
    .innerJoin(products, eq(products.id, purchaseRequisitionItems.productId))
    .where(and(eq(purchaseRequisitionItems.purchaseRequisitionId, id), eq(purchaseRequisitionItems.tenantId, tenantId)))
    .orderBy(asc(purchaseRequisitionItems.lineNumber));

  return { ...requisition, items };
}

export async function createRequisition(tenantId: string, input: CreateRequisitionInput, createdBy: string) {
  const estimates = computeEstimates(input.items);

  return db.transaction(async (tx) => {
    const prNumber = await nextDocumentNumber(tx, tenantId, 'REQUISITION');

    const [requisition] = await tx
      .insert(purchaseRequisitions)
      .values({
        tenantId,
        prNumber,
        prDate: input.prDate,
        requestedById: createdBy,
        requestTypeId: input.requestTypeId,
        departmentId: input.departmentId,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        requiredDate: input.requiredDate,
        priority: input.priority,
        remarks: input.remarks,
        status: 'DRAFT',
        estimatedValue: estimates.total.toFixed(MONEY),
        createdBy,
      })
      .returning();

    if (!requisition) throw new Error('Failed to create purchase requisition');

    await tx.insert(purchaseRequisitionItems).values(
      input.items.map((item, index) => ({
        tenantId,
        purchaseRequisitionId: requisition.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        requestedQuantity: item.requestedQuantity.toFixed(QTY),
        uomId: item.uomId,
        requiredDate: item.requiredDate,
        estimatedRate: (item.estimatedRate ?? 0).toFixed(MONEY),
        estimatedAmount: estimates.lines[index]!.toFixed(MONEY),
      })),
    );

    return requisition;
  });
}

export async function updateRequisition(tenantId: string, id: string, input: UpdateRequisitionInput, updatedBy: string) {
  const existing = await getRequisitionById(tenantId, id);
  if (!(REQUISITION_EDITABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A requisition in status ${existing.status} can no longer be edited`);
  }

  return db.transaction(async (tx) => {
    const estimates = input.items ? computeEstimates(input.items) : null;

    if (input.items && estimates) {
      await tx
        .delete(purchaseRequisitionItems)
        .where(and(eq(purchaseRequisitionItems.purchaseRequisitionId, id), eq(purchaseRequisitionItems.tenantId, tenantId)));
      await tx.insert(purchaseRequisitionItems).values(
        input.items.map((item, index) => ({
          tenantId,
          purchaseRequisitionId: id,
          lineNumber: index + 1,
          productId: item.productId,
          description: item.description,
          requestedQuantity: item.requestedQuantity.toFixed(QTY),
          uomId: item.uomId,
          requiredDate: item.requiredDate,
          estimatedRate: (item.estimatedRate ?? 0).toFixed(MONEY),
          estimatedAmount: estimates.lines[index]!.toFixed(MONEY),
        })),
      );
    }

    const [updated] = await tx
      .update(purchaseRequisitions)
      .set({
        prDate: input.prDate,
        requestTypeId: input.requestTypeId,
        departmentId: input.departmentId,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        requiredDate: input.requiredDate,
        priority: input.priority,
        remarks: input.remarks,
        ...(estimates ? { estimatedValue: estimates.total.toFixed(MONEY) } : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(purchaseRequisitions.id, id), eq(purchaseRequisitions.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function submitRequisition(tenantId: string, id: string, updatedBy: string) {
  const existing = await getRequisitionById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a draft requisition can be submitted (current status: ${existing.status})`);
  }

  const [updated] = await db
    .update(purchaseRequisitions)
    .set({ status: 'PENDING_APPROVAL', updatedBy, updatedAt: new Date() })
    .where(and(eq(purchaseRequisitions.id, id), eq(purchaseRequisitions.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/** Single-level approval — a requisition authorises purchasing to source, not to spend. */
export async function decideRequisition(tenantId: string, id: string, input: DecideRequisitionInput, approverId: string) {
  const existing = await getRequisitionById(tenantId, id);
  if (existing.status !== 'PENDING_APPROVAL') {
    throw new ConflictError(`Only a requisition pending approval can be decided (current status: ${existing.status})`);
  }

  const approved = input.decision === 'APPROVED';
  const [updated] = await db
    .update(purchaseRequisitions)
    .set({
      status: approved ? 'APPROVED' : 'REJECTED',
      approvedById: approverId,
      approvedAt: new Date(),
      approvalComments: input.comments,
      rejectedReason: approved ? null : (input.comments ?? 'Rejected'),
      updatedBy: approverId,
      updatedAt: new Date(),
    })
    .where(and(eq(purchaseRequisitions.id, id), eq(purchaseRequisitions.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteRequisition(tenantId: string, id: string, deletedBy: string) {
  const existing = await getRequisitionById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError('Only a draft requisition can be deleted');
  }
  await db
    .update(purchaseRequisitions)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(purchaseRequisitions.id, id), eq(purchaseRequisitions.tenantId, tenantId)));
  return existing;
}

/** Approved requisitions available to source via an RFQ. */
export async function listSourceableRequisitions(tenantId: string) {
  return db
    .select({
      id: purchaseRequisitions.id,
      prNumber: purchaseRequisitions.prNumber,
      prDate: purchaseRequisitions.prDate,
      priority: purchaseRequisitions.priority,
      estimatedValue: purchaseRequisitions.estimatedValue,
    })
    .from(purchaseRequisitions)
    .where(and(eq(purchaseRequisitions.tenantId, tenantId), notDeleted(), eq(purchaseRequisitions.status, 'APPROVED')))
    .orderBy(desc(purchaseRequisitions.prDate));
}

export async function markRequisitionSourced(tenantId: string, id: string, updatedBy: string) {
  await db
    .update(purchaseRequisitions)
    .set({ status: 'CONVERTED_TO_RFQ', updatedBy, updatedAt: new Date() })
    .where(and(eq(purchaseRequisitions.id, id), eq(purchaseRequisitions.tenantId, tenantId)));
}