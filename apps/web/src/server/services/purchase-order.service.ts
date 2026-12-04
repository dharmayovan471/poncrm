import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or } from 'drizzle-orm';
import {
  PO_EDITABLE_STATUSES,
  type ApprovePurchaseOrderInput,
  type CreatePurchaseOrderInput,
  type PurchaseOrderItemInput,
  type PurchaseOrderListQuery,
  type UpdatePurchaseOrderInput,
} from '@pon/shared';
import {
  db,
  purchaseOrderAmendments,
  purchaseOrderApprovals,
  purchaseOrderItems,
  purchaseOrders,
  products,
  suppliers,
  tenants,
  uoms,
  users,
  warehouses,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';

function notDeleted() {
  return isNull(purchaseOrders.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round = (value: number) => Math.round(value * 100) / 100;

export interface ComputedLine {
  gross: number;
  discountAmount: number;
  taxable: number;
  taxAmount: number;
  freight: number;
  lineTotal: number;
}

export interface ComputedTotals {
  lines: ComputedLine[];
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  freightAmount: number;
  otherCharges: number;
  roundOff: number;
  grandTotal: number;
}

/**
 * The single source of truth for PO money. Derives every amount from the
 * pricing INPUTS only (quantity, rate, discount %, tax %, freight); any
 * total supplied by the client is ignored entirely — see spec §7.
 *
 * Order of operations: discount comes off the gross, tax applies to the
 * discounted (taxable) amount, freight and other charges are added after
 * tax, and the grand total is rounded to the nearest whole currency unit
 * with the difference captured as roundOff so the books still balance.
 */
export function recalculatePurchaseOrderTotals(items: PurchaseOrderItemInput[], otherCharges = 0): ComputedTotals {
  const lines: ComputedLine[] = items.map((item) => {
    const gross = round(item.quantity * item.unitRate);
    const discountAmount = round((gross * (item.discountPercent ?? 0)) / 100);
    const taxable = round(gross - discountAmount);
    const taxAmount = round((taxable * (item.taxPercent ?? 0)) / 100);
    const freight = round(item.freight ?? 0);
    return { gross, discountAmount, taxable, taxAmount, freight, lineTotal: round(taxable + taxAmount + freight) };
  });

  const sum = (pick: (line: ComputedLine) => number) => round(lines.reduce((acc, line) => acc + pick(line), 0));

  const grossAmount = sum((l) => l.gross);
  const discountAmount = sum((l) => l.discountAmount);
  const taxableAmount = sum((l) => l.taxable);
  const taxAmount = sum((l) => l.taxAmount);
  const freightAmount = sum((l) => l.freight);
  const charges = round(otherCharges);

  const beforeRounding = round(taxableAmount + taxAmount + freightAmount + charges);
  const grandTotal = Math.round(beforeRounding);
  const roundOff = round(grandTotal - beforeRounding);

  return {
    lines,
    grossAmount,
    discountAmount,
    taxableAmount,
    taxAmount,
    freightAmount,
    otherCharges: charges,
    roundOff,
    grandTotal,
  };
}

/**
 * Tenant-configurable approval thresholds (spec §10). Held as a constant for
 * this phase; a per-tenant configuration table replaces it in the approval
 * phase without changing this function's signature.
 */
export function requiredApprovalLevels(grandTotal: number): number {
  if (grandTotal > 500_000) return 3;
  if (grandTotal >= 50_000) return 2;
  return 1;
}

export async function listPurchaseOrders(tenantId: string, query: PurchaseOrderListQuery) {
  const conditions = [eq(purchaseOrders.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(or(ilike(purchaseOrders.poNumber, `%${query.search}%`), ilike(suppliers.supplierName, `%${query.search}%`))!);
  }
  if (query.status) conditions.push(eq(purchaseOrders.status, query.status));
  if (query.supplierId) conditions.push(eq(purchaseOrders.supplierId, query.supplierId));
  if (query.warehouseId) conditions.push(eq(purchaseOrders.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(purchaseOrders.poDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(purchaseOrders.poDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    poNumber: purchaseOrders.poNumber,
    poDate: purchaseOrders.poDate,
    grandTotal: purchaseOrders.grandTotal,
    status: purchaseOrders.status,
    createdAt: purchaseOrders.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        poDate: purchaseOrders.poDate,
        supplierId: purchaseOrders.supplierId,
        supplierName: suppliers.supplierName,
        warehouseId: purchaseOrders.warehouseId,
        warehouseName: warehouses.name,
        currency: purchaseOrders.currency,
        grandTotal: purchaseOrders.grandTotal,
        status: purchaseOrders.status,
        expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
        createdAt: purchaseOrders.createdAt,
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/** Header + items + approval trail. Every lookup is tenant-scoped. */
export async function getPurchaseOrderById(tenantId: string, id: string) {
  const order = await db.query.purchaseOrders.findFirst({
    where: and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId), notDeleted()),
  });
  if (!order) throw new NotFoundError('Purchase order');

  const [items, approvals] = await Promise.all([
    db
      .select()
      .from(purchaseOrderItems)
      .where(and(eq(purchaseOrderItems.purchaseOrderId, id), eq(purchaseOrderItems.tenantId, tenantId)))
      .orderBy(asc(purchaseOrderItems.lineNumber)),
    db
      .select()
      .from(purchaseOrderApprovals)
      .where(and(eq(purchaseOrderApprovals.purchaseOrderId, id), eq(purchaseOrderApprovals.tenantId, tenantId)))
      .orderBy(asc(purchaseOrderApprovals.decidedAt)),
  ]);

  return { ...order, items, approvals };
}

/**
 * Everything the printed Purchase Order needs beyond the order itself: the
 * buyer's letterhead, the supplier, the ship-to warehouse and each line's
 * product code, name, HSN and unit. Read-only; every lookup is tenant-scoped.
 */
export async function getPurchaseOrderPrintData(tenantId: string, id: string) {
  const order = await getPurchaseOrderById(tenantId, id);

  const [lines, [company], [supplier], [warehouse], [buyer], [creator]] = await Promise.all([
    db
      .select({
        id: purchaseOrderItems.id,
        productCode: products.productCode,
        productName: products.productName,
        hsnSacCode: products.hsnSacCode,
        uom: uoms.code,
      })
      .from(purchaseOrderItems)
      .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
      .leftJoin(uoms, eq(uoms.id, purchaseOrderItems.uomId))
      .where(and(eq(purchaseOrderItems.purchaseOrderId, id), eq(purchaseOrderItems.tenantId, tenantId))),
    db
      .select({
        companyName: tenants.companyName,
        legalName: tenants.legalName,
        email: tenants.email,
        mobile: tenants.mobile,
        addressLine1: tenants.addressLine1,
        addressLine2: tenants.addressLine2,
        city: tenants.city,
        state: tenants.state,
        country: tenants.country,
        postalCode: tenants.postalCode,
        taxGstNumber: tenants.taxGstNumber,
        logoUrl: tenants.logoUrl,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1),
    db.select().from(suppliers).where(and(eq(suppliers.id, order.supplierId), eq(suppliers.tenantId, tenantId))).limit(1),
    db.select().from(warehouses).where(and(eq(warehouses.id, order.warehouseId), eq(warehouses.tenantId, tenantId))).limit(1),
    order.buyerId
      ? db.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(and(eq(users.id, order.buyerId), eq(users.tenantId, tenantId))).limit(1)
      : Promise.resolve([undefined]),
    order.createdBy
      ? db.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(and(eq(users.id, order.createdBy), eq(users.tenantId, tenantId))).limit(1)
      : Promise.resolve([undefined]),
  ]);

  // Same rule as the purchase invoice: IGST across states, CGST + SGST within
  // one. Unknown state on either side defaults to intra-state.
  const companyState = company?.state?.trim().toLowerCase();
  const supplierState = supplier?.state?.trim().toLowerCase();
  const isInterState = Boolean(companyState && supplierState && companyState !== supplierState);

  const fullName = (u?: { firstName: string; lastName: string }) => (u ? `${u.firstName} ${u.lastName}`.trim() : null);

  return {
    company: company ?? null,
    supplier: supplier ?? null,
    warehouse: warehouse ?? null,
    buyerName: fullName(buyer),
    preparedBy: fullName(creator),
    isInterState,
    placeOfSupply: company?.state ?? null,
    lines: Object.fromEntries(lines.map((l) => [l.id, { productCode: l.productCode, productName: l.productName, hsnSacCode: l.hsnSacCode, uom: l.uom }])),
  };
}

export async function createPurchaseOrder(tenantId: string, input: CreatePurchaseOrderInput, createdBy: string) {
  const totals = recalculatePurchaseOrderTotals(input.items, input.otherCharges);
  const supplier = await db.query.suppliers.findFirst({ where: eq(suppliers.id, input.supplierId), columns: { supplierCode: true } });

  // Header, lines and the number allocation must all land or none of them.
  return db.transaction(async (tx) => {
    const poNumber = await allocateDocumentNumber(tx, tenantId, 'PURCHASE_ORDER', { supplierCode: supplier?.supplierCode });

    const [order] = await tx
      .insert(purchaseOrders)
      .values({
        tenantId,
        poNumber,
        poDate: input.poDate,
        supplierId: input.supplierId,
        supplierContact: input.supplierContact,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        buyerId: input.buyerId,
        currency: input.currency,
        paymentTerms: input.paymentTerms,
        deliveryTerms: input.deliveryTerms,
        expectedDeliveryDate: input.expectedDeliveryDate,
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
        createdBy,
      })
      .returning();

    if (!order) throw new Error('Failed to create purchase order');

    await tx.insert(purchaseOrderItems).values(
      input.items.map((item, index) => ({
        tenantId,
        purchaseOrderId: order.id,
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

    return order;
  });
}

export async function updatePurchaseOrder(tenantId: string, id: string, input: UpdatePurchaseOrderInput, updatedBy: string) {
  const existing = await getPurchaseOrderById(tenantId, id);
  if (!(PO_EDITABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A purchase order in status ${existing.status} can no longer be edited`);
  }

  return db.transaction(async (tx) => {
    // Items replace wholesale when supplied; totals always come from the
    // resulting line set, never from the request.
    const items = input.items;
    const totals = items
      ? recalculatePurchaseOrderTotals(items, input.otherCharges ?? Number(existing.otherCharges))
      : null;

    if (items && totals) {
      await tx.delete(purchaseOrderItems).where(and(eq(purchaseOrderItems.purchaseOrderId, id), eq(purchaseOrderItems.tenantId, tenantId)));
      await tx.insert(purchaseOrderItems).values(
        items.map((item, index) => ({
          tenantId,
          purchaseOrderId: id,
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
      .update(purchaseOrders)
      .set({
        poDate: input.poDate,
        supplierId: input.supplierId,
        supplierContact: input.supplierContact,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        buyerId: input.buyerId,
        currency: input.currency,
        paymentTerms: input.paymentTerms,
        deliveryTerms: input.deliveryTerms,
        expectedDeliveryDate: input.expectedDeliveryDate,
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
              requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
            }
          : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function submitPurchaseOrder(tenantId: string, id: string, updatedBy: string) {
  const existing = await getPurchaseOrderById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a draft purchase order can be submitted (current status: ${existing.status})`);
  }

  const [updated] = await db
    .update(purchaseOrders)
    .set({ status: 'PENDING_APPROVAL', updatedBy, updatedAt: new Date() })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/**
 * Records one approver's decision and advances the PO.
 *
 * A rejection returns the PO to DRAFT immediately. An approval only flips
 * the status to APPROVED once every required level has signed off, so a
 * high-value PO cannot be approved by a single approver.
 *
 * When the approval was triggered by an amendment, rejecting it rolls the
 * order back to the snapshot taken before the amendment. Leaving the amended
 * terms in place on a rejected order would mean goods could be received
 * against terms nobody signed off.
 */
export async function decidePurchaseOrder(
  tenantId: string,
  id: string,
  input: ApprovePurchaseOrderInput,
  approverId: string,
) {
  const existing = await getPurchaseOrderById(tenantId, id);
  if (existing.status !== 'PENDING_APPROVAL') {
    throw new ConflictError(`Only a purchase order pending approval can be decided (current status: ${existing.status})`);
  }

  return db.transaction(async (tx) => {
    const level = existing.currentApprovalLevel + 1;

    await tx.insert(purchaseOrderApprovals).values({
      tenantId,
      purchaseOrderId: id,
      approvalLevel: level,
      approverId,
      decision: input.decision,
      comments: input.comments,
    });

    const rejected = input.decision === 'REJECTED';
    const fullyApproved = !rejected && level >= existing.requiredApprovalLevels;

    // An amended order comes back through approval carrying its receipts, so
    // "approved" has to be re-derived from what has actually been received —
    // flipping it flatly to APPROVED would erase a partial receipt.
    const received = existing.items.reduce((sum, item) => sum + Number(item.receivedQuantity), 0);
    const fullyReceived =
      existing.items.length > 0 && existing.items.every((item) => Number(item.receivedQuantity) >= Number(item.quantity));
    const approvedStatus = fullyReceived ? 'FULLY_RECEIVED' : received > 0 ? 'PARTIALLY_RECEIVED' : 'APPROVED';

    // Is this approval round the consequence of an amendment?
    const [pendingAmendment] = await tx
      .select()
      .from(purchaseOrderAmendments)
      .where(
        and(
          eq(purchaseOrderAmendments.purchaseOrderId, id),
          eq(purchaseOrderAmendments.tenantId, tenantId),
          eq(purchaseOrderAmendments.status, 'PENDING_APPROVAL'),
        ),
      )
      .orderBy(desc(purchaseOrderAmendments.amendmentNumber))
      .limit(1);

    if (rejected && pendingAmendment) {
      const restored = await revertAmendment(tx, tenantId, id, pendingAmendment, approverId);
      return { before: existing, after: restored, revertedAmendmentNumber: pendingAmendment.amendmentNumber };
    }

    if (fullyApproved && pendingAmendment) {
      await tx
        .update(purchaseOrderAmendments)
        .set({ status: 'ACCEPTED' })
        .where(and(eq(purchaseOrderAmendments.id, pendingAmendment.id), eq(purchaseOrderAmendments.tenantId, tenantId)));
    }

    const [updated] = await tx
      .update(purchaseOrders)
      .set({
        currentApprovalLevel: rejected ? 0 : level,
        status: rejected ? 'DRAFT' : fullyApproved ? approvedStatus : 'PENDING_APPROVAL',
        approvedAt: fullyApproved ? new Date() : null,
        updatedBy: approverId,
        updatedAt: new Date(),
      })
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

type AmendmentSnapshot = {
  order: Record<string, unknown>;
  items: Record<string, unknown>[];
};

/**
 * Restores an order to the state captured before an amendment.
 *
 * Receipts cannot move while an amendment is awaiting approval — the order
 * sits in PENDING_APPROVAL, which GRN refuses to receive against — so the
 * snapshot's received quantities are still current and can be restored as-is.
 */
async function revertAmendment(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  tenantId: string,
  purchaseOrderId: string,
  amendment: { id: string; amendmentNumber: number; snapshot: unknown; statusBefore: string },
  actorId: string,
) {
  const snapshot = amendment.snapshot as AmendmentSnapshot;
  const order = snapshot.order ?? {};
  const items = snapshot.items ?? [];

  if (items.length > 0) {
    // Restore each line by its own id. The amendment updated lines in place
    // rather than replacing them, so those ids still exist — and a GRN row
    // pointing at one must keep pointing at it.
    const snapshotIds = new Set(items.map((item) => String(item['id'])));

    const current = await tx
      .select({ id: purchaseOrderItems.id })
      .from(purchaseOrderItems)
      .where(and(eq(purchaseOrderItems.purchaseOrderId, purchaseOrderId), eq(purchaseOrderItems.tenantId, tenantId)));

    for (const item of items) {
      await tx
        .update(purchaseOrderItems)
        .set({
          lineNumber: item['lineNumber'] as number,
          productId: item['productId'] as string,
          description: (item['description'] as string | null) ?? null,
          quantity: String(item['quantity']),
          uomId: (item['uomId'] as string | null) ?? null,
          unitRate: String(item['unitRate']),
          discountPercent: String(item['discountPercent'] ?? '0'),
          discountAmount: String(item['discountAmount'] ?? '0'),
          taxPercent: String(item['taxPercent'] ?? '0'),
          taxAmount: String(item['taxAmount'] ?? '0'),
          freight: String(item['freight'] ?? '0'),
          lineTotal: String(item['lineTotal'] ?? '0'),
          receivedQuantity: String(item['receivedQuantity'] ?? '0'),
          updatedAt: new Date(),
        })
        .where(and(eq(purchaseOrderItems.id, String(item['id'])), eq(purchaseOrderItems.tenantId, tenantId)));
    }

    // Lines the amendment added are not part of the restored version. They
    // cannot carry receipts — the order was closed to receipt while the
    // amendment awaited approval.
    for (const row of current) {
      if (snapshotIds.has(row.id)) continue;
      await tx
        .delete(purchaseOrderItems)
        .where(and(eq(purchaseOrderItems.id, row.id), eq(purchaseOrderItems.tenantId, tenantId)));
    }
  }

  await tx
    .update(purchaseOrderAmendments)
    .set({ status: 'REVERTED', revertedAt: new Date() })
    .where(and(eq(purchaseOrderAmendments.id, amendment.id), eq(purchaseOrderAmendments.tenantId, tenantId)));

  const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

  const [restored] = await tx
    .update(purchaseOrders)
    .set({
      poDate: text(order['poDate'])!,
      supplierContact: text(order['supplierContact']),
      billingAddress: text(order['billingAddress']),
      shippingAddress: text(order['shippingAddress']),
      warehouseId: order['warehouseId'] as string,
      buyerId: (order['buyerId'] as string | null) ?? null,
      paymentTerms: text(order['paymentTerms']),
      deliveryTerms: text(order['deliveryTerms']),
      expectedDeliveryDate: text(order['expectedDeliveryDate']),
      remarks: text(order['remarks']),
      grossAmount: String(order['grossAmount']),
      discountAmount: String(order['discountAmount']),
      taxableAmount: String(order['taxableAmount']),
      taxAmount: String(order['taxAmount']),
      freightAmount: String(order['freightAmount']),
      otherCharges: String(order['otherCharges']),
      roundOff: String(order['roundOff']),
      grandTotal: String(order['grandTotal']),
      requiredApprovalLevels: (order['requiredApprovalLevels'] as number) ?? 1,
      currentApprovalLevel: (order['currentApprovalLevel'] as number) ?? 0,
      approvedAt: order['approvedAt'] ? new Date(order['approvedAt'] as string) : null,
      // The order returns to the version it held before the amendment.
      amendmentNumber: amendment.amendmentNumber - 1,
      status: amendment.statusBefore as 'APPROVED' | 'PARTIALLY_RECEIVED',
      updatedBy: actorId,
      updatedAt: new Date(),
    })
    .where(and(eq(purchaseOrders.id, purchaseOrderId), eq(purchaseOrders.tenantId, tenantId)))
    .returning();

  return restored!;
}

export async function cancelPurchaseOrder(tenantId: string, id: string, reason: string, updatedBy: string) {
  const existing = await getPurchaseOrderById(tenantId, id);
  if (existing.status === 'CANCELLED') throw new ConflictError('This purchase order is already cancelled');
  // Cancelling after receipt would orphan posted stock.
  if (['PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CLOSED'].includes(existing.status)) {
    throw new ConflictError(`A purchase order in status ${existing.status} cannot be cancelled — goods have already been received`);
  }

  const [updated] = await db
    .update(purchaseOrders)
    .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, updatedBy, updatedAt: new Date() })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deletePurchaseOrder(tenantId: string, id: string, deletedBy: string) {
  const existing = await getPurchaseOrderById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError('Only a draft purchase order can be deleted; cancel it instead');
  }
  await db
    .update(purchaseOrders)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)));
  return existing;
}

/** Open (not yet fully received) lines for a PO, used to build a GRN. */
export async function getReceivableLines(tenantId: string, purchaseOrderId: string) {
  const lines = await db
    .select()
    .from(purchaseOrderItems)
    .where(and(eq(purchaseOrderItems.purchaseOrderId, purchaseOrderId), eq(purchaseOrderItems.tenantId, tenantId)))
    .orderBy(asc(purchaseOrderItems.lineNumber));

  return lines
    .map((line) => ({
      ...line,
      pendingQuantity: Number(line.quantity) - Number(line.receivedQuantity),
    }))
    .filter((line) => line.pendingQuantity > 0);
}

export async function getPurchaseOrdersByIds(tenantId: string, ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.tenantId, tenantId), inArray(purchaseOrders.id, ids), notDeleted()));
}
