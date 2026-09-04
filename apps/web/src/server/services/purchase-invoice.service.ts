import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import {
  INVOICE_EDITABLE_STATUSES,
  INVOICE_PAYABLE_STATUSES,
  type CancelInvoiceInput,
  type CreateInvoiceInput,
  type InvoiceItemInput,
  type InvoiceListQuery,
  type RecordPaymentInput,
  type UpdateInvoiceInput,
} from '@pon/shared';
import {
  db,
  goodsReceiptNotes,
  grnItems,
  products,
  purchaseInvoiceItems,
  purchaseInvoicePayments,
  purchaseInvoices,
  purchaseOrders,
  suppliers,
  tenants,
  warehouses,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';

function notDeleted() {
  return isNull(purchaseInvoices.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (value: number) => Math.round(value * 100) / 100;

export interface InvoiceLineTotals {
  gross: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  lineTotal: number;
}

export interface InvoiceTotals {
  lines: InvoiceLineTotals[];
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  totalTaxAmount: number;
  freightAmount: number;
  otherCharges: number;
  roundOff: number;
  invoiceTotal: number;
}

/**
 * The single source of truth for invoice money.
 *
 * GST split: for an intra-state supply the rate is halved into CGST and SGST;
 * for an inter-state supply the whole rate lands in IGST. That decision comes
 * from `isInterState`, which the service derives by comparing the supplier's
 * state with the company's — never from the client, which must not be able to
 * choose which tax heads a purchase reports under.
 *
 * Cess is always a separate component and is never split.
 */
export function recalculateInvoiceTotals(
  items: InvoiceItemInput[],
  isInterState: boolean,
  freightAmount = 0,
  otherCharges = 0,
): InvoiceTotals {
  const lines: InvoiceLineTotals[] = items.map((item) => {
    const gross = round2(item.quantity * item.unitRate);
    const discountAmount = round2((gross * (item.discountPercent ?? 0)) / 100);
    const taxableAmount = round2(gross - discountAmount);

    const taxPercent = item.taxPercent ?? 0;
    const totalTax = round2((taxableAmount * taxPercent) / 100);

    // Halving on the amount (not the rate) keeps CGST + SGST exactly equal to
    // the total tax even when the rate is odd, e.g. 5% on 101.
    const half = round2(totalTax / 2);
    const cgstAmount = isInterState ? 0 : half;
    const sgstAmount = isInterState ? 0 : round2(totalTax - half);
    const igstAmount = isInterState ? totalTax : 0;

    const cessAmount = round2((taxableAmount * (item.cessPercent ?? 0)) / 100);

    return {
      gross,
      discountAmount,
      taxableAmount,
      cgstAmount,
      sgstAmount,
      igstAmount,
      cessAmount,
      lineTotal: round2(taxableAmount + cgstAmount + sgstAmount + igstAmount + cessAmount),
    };
  });

  const sum = (pick: (l: InvoiceLineTotals) => number) => round2(lines.reduce((acc, l) => acc + pick(l), 0));

  const grossAmount = sum((l) => l.gross);
  const discountAmount = sum((l) => l.discountAmount);
  const taxableAmount = sum((l) => l.taxableAmount);
  const cgstAmount = sum((l) => l.cgstAmount);
  const sgstAmount = sum((l) => l.sgstAmount);
  const igstAmount = sum((l) => l.igstAmount);
  const cessAmount = sum((l) => l.cessAmount);
  const totalTaxAmount = round2(cgstAmount + sgstAmount + igstAmount + cessAmount);

  const freight = round2(freightAmount);
  const charges = round2(otherCharges);
  const beforeRounding = round2(taxableAmount + totalTaxAmount + freight + charges);
  const invoiceTotal = Math.round(beforeRounding);

  return {
    lines,
    grossAmount,
    discountAmount,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    cessAmount,
    totalTaxAmount,
    freightAmount: freight,
    otherCharges: charges,
    roundOff: round2(invoiceTotal - beforeRounding),
    invoiceTotal,
  };
}

/**
 * Decides whether a supply crossed a state line, by comparing the supplier's
 * state with the company's registered state. Missing state on either side is
 * treated as intra-state (the common case) rather than guessing.
 */
async function resolveInterState(tenantId: string, supplierId: string): Promise<{ isInterState: boolean; placeOfSupply?: string }> {
  const [company] = await db.select({ state: tenants.state }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const [supplier] = await db
    .select({ state: suppliers.state })
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.tenantId, tenantId)))
    .limit(1);

  const companyState = company?.state?.trim().toLowerCase();
  const supplierState = supplier?.state?.trim().toLowerCase();
  if (!companyState || !supplierState) return { isInterState: false, placeOfSupply: supplier?.state ?? undefined };

  return { isInterState: companyState !== supplierState, placeOfSupply: supplier?.state ?? undefined };
}

/** Payment state is always derived from the amounts, never set directly. */
function derivePaymentStatus(invoiceTotal: number, paidAmount: number, current: string): string {
  if (current === 'CANCELLED' || current === 'DRAFT' || current === 'RECEIVED') return current;
  if (paidAmount <= 0) return 'VERIFIED';
  return paidAmount >= invoiceTotal ? 'PAID' : 'PARTIALLY_PAID';
}

export async function listInvoices(tenantId: string, query: InvoiceListQuery) {
  const conditions = [eq(purchaseInvoices.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(
        ilike(purchaseInvoices.invoiceNumber, `%${query.search}%`),
        ilike(purchaseInvoices.supplierInvoiceNumber, `%${query.search}%`),
        ilike(suppliers.supplierName, `%${query.search}%`),
      )!,
    );
  }
  if (query.status) conditions.push(eq(purchaseInvoices.status, query.status));
  if (query.supplierId) conditions.push(eq(purchaseInvoices.supplierId, query.supplierId));
  if (query.warehouseId) conditions.push(eq(purchaseInvoices.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(purchaseInvoices.invoiceDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(purchaseInvoices.invoiceDate, query.dateTo));
  if (query.outstandingOnly) {
    conditions.push(sql`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount} > 0`);
    conditions.push(sql`${purchaseInvoices.status} not in ('DRAFT', 'CANCELLED')`);
  }
  if (query.overdueOnly) {
    conditions.push(sql`${purchaseInvoices.dueDate} is not null and ${purchaseInvoices.dueDate} < current_date`);
    conditions.push(sql`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount} > 0`);
    conditions.push(sql`${purchaseInvoices.status} not in ('DRAFT', 'CANCELLED')`);
  }
  const where = and(...conditions);

  const sortColumn = {
    invoiceNumber: purchaseInvoices.invoiceNumber,
    invoiceDate: purchaseInvoices.invoiceDate,
    dueDate: purchaseInvoices.dueDate,
    invoiceTotal: purchaseInvoices.invoiceTotal,
    status: purchaseInvoices.status,
    createdAt: purchaseInvoices.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: purchaseInvoices.id,
        invoiceNumber: purchaseInvoices.invoiceNumber,
        supplierInvoiceNumber: purchaseInvoices.supplierInvoiceNumber,
        invoiceDate: purchaseInvoices.invoiceDate,
        dueDate: purchaseInvoices.dueDate,
        supplierId: purchaseInvoices.supplierId,
        supplierName: suppliers.supplierName,
        purchaseOrderId: purchaseInvoices.purchaseOrderId,
        poNumber: purchaseOrders.poNumber,
        grnId: purchaseInvoices.grnId,
        grnNumber: goodsReceiptNotes.grnNumber,
        warehouseId: purchaseInvoices.warehouseId,
        warehouseName: warehouses.name,
        currency: purchaseInvoices.currency,
        taxableAmount: purchaseInvoices.taxableAmount,
        totalTaxAmount: purchaseInvoices.totalTaxAmount,
        invoiceTotal: purchaseInvoices.invoiceTotal,
        paidAmount: purchaseInvoices.paidAmount,
        outstandingAmount: sql<string>`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount}`,
        status: purchaseInvoices.status,
        createdAt: purchaseInvoices.createdAt,
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchaseInvoices.purchaseOrderId))
      .leftJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, purchaseInvoices.grnId))
      .leftJoin(warehouses, eq(warehouses.id, purchaseInvoices.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/** Full invoice with everything the printable copy needs, including company and supplier detail. */
export async function getInvoiceById(tenantId: string, id: string) {
  const invoice = await db.query.purchaseInvoices.findFirst({
    where: and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.tenantId, tenantId), notDeleted()),
  });
  if (!invoice) throw new NotFoundError('Purchase invoice');

  const [items, payments, [company], [supplier], [warehouse], [order], [grn]] = await Promise.all([
    db
      .select({
        id: purchaseInvoiceItems.id,
        lineNumber: purchaseInvoiceItems.lineNumber,
        productId: purchaseInvoiceItems.productId,
        productName: products.productName,
        productCode: products.productCode,
        sku: products.sku,
        description: purchaseInvoiceItems.description,
        hsnSacCode: purchaseInvoiceItems.hsnSacCode,
        quantity: purchaseInvoiceItems.quantity,
        unitRate: purchaseInvoiceItems.unitRate,
        discountPercent: purchaseInvoiceItems.discountPercent,
        discountAmount: purchaseInvoiceItems.discountAmount,
        taxableAmount: purchaseInvoiceItems.taxableAmount,
        taxPercent: purchaseInvoiceItems.taxPercent,
        cgstAmount: purchaseInvoiceItems.cgstAmount,
        sgstAmount: purchaseInvoiceItems.sgstAmount,
        igstAmount: purchaseInvoiceItems.igstAmount,
        cessPercent: purchaseInvoiceItems.cessPercent,
        cessAmount: purchaseInvoiceItems.cessAmount,
        lineTotal: purchaseInvoiceItems.lineTotal,
      })
      .from(purchaseInvoiceItems)
      .innerJoin(products, eq(products.id, purchaseInvoiceItems.productId))
      .where(and(eq(purchaseInvoiceItems.purchaseInvoiceId, id), eq(purchaseInvoiceItems.tenantId, tenantId)))
      .orderBy(asc(purchaseInvoiceItems.lineNumber)),
    db
      .select()
      .from(purchaseInvoicePayments)
      .where(and(eq(purchaseInvoicePayments.purchaseInvoiceId, id), eq(purchaseInvoicePayments.tenantId, tenantId)))
      .orderBy(asc(purchaseInvoicePayments.paymentDate)),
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
    db.select().from(suppliers).where(eq(suppliers.id, invoice.supplierId)).limit(1),
    invoice.warehouseId
      ? db.select().from(warehouses).where(eq(warehouses.id, invoice.warehouseId)).limit(1)
      : Promise.resolve([undefined]),
    invoice.purchaseOrderId
      ? db.select({ poNumber: purchaseOrders.poNumber, poDate: purchaseOrders.poDate }).from(purchaseOrders).where(eq(purchaseOrders.id, invoice.purchaseOrderId)).limit(1)
      : Promise.resolve([undefined]),
    invoice.grnId
      ? db.select({ grnNumber: goodsReceiptNotes.grnNumber, grnDate: goodsReceiptNotes.grnDate }).from(goodsReceiptNotes).where(eq(goodsReceiptNotes.id, invoice.grnId)).limit(1)
      : Promise.resolve([undefined]),
  ]);

  const outstandingAmount = round2(Number(invoice.invoiceTotal) - Number(invoice.paidAmount));

  // The CGST/SGST vs IGST split can only be decided when both states are
  // known. When one is missing the service defaults to intra-state, which is
  // usually right but silently wrong for a genuine inter-state purchase — so
  // the screen is told, rather than presenting a guess as a fact.
  const taxSplitDetermined = Boolean(company?.state?.trim() && supplier?.state?.trim());

  return {
    ...invoice,
    outstandingAmount: outstandingAmount.toFixed(MONEY),
    taxSplitDetermined,
    items,
    payments,
    company: company ?? null,
    supplier: supplier ?? null,
    warehouse: warehouse ?? null,
    purchaseOrder: order ?? null,
    grn: grn ?? null,
  };
}

export async function createInvoice(tenantId: string, input: CreateInvoiceInput, createdBy: string) {
  const { isInterState, placeOfSupply } = await resolveInterState(tenantId, input.supplierId);
  const totals = recalculateInvoiceTotals(input.items, isInterState, input.freightAmount, input.otherCharges);

  // A GRN may only be invoiced once — otherwise the same receipt creates two payables.
  if (input.grnId) {
    const existing = await db.query.purchaseInvoices.findFirst({
      where: and(eq(purchaseInvoices.tenantId, tenantId), eq(purchaseInvoices.grnId, input.grnId), notDeleted()),
    });
    if (existing) {
      throw new ConflictError(`That goods receipt has already been invoiced as ${existing.invoiceNumber}`);
    }
  }

  return db.transaction(async (tx) => {
    const invoiceNumber = await allocateDocumentNumber(tx, tenantId, 'PURCHASE_INVOICE');

    const [invoice] = await tx
      .insert(purchaseInvoices)
      .values({
        tenantId,
        invoiceNumber,
        supplierInvoiceNumber: input.supplierInvoiceNumber,
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate,
        supplierId: input.supplierId,
        purchaseOrderId: input.purchaseOrderId,
        grnId: input.grnId,
        warehouseId: input.warehouseId,
        invoiceTypeId: input.invoiceTypeId,
        currency: input.currency,
        paymentTerms: input.paymentTerms,
        creditDays: input.creditDays ?? 0,
        isInterState: isInterState ? '1' : '0',
        placeOfSupply: input.placeOfSupply ?? placeOfSupply,
        grossAmount: totals.grossAmount.toFixed(MONEY),
        discountAmount: totals.discountAmount.toFixed(MONEY),
        taxableAmount: totals.taxableAmount.toFixed(MONEY),
        cgstAmount: totals.cgstAmount.toFixed(MONEY),
        sgstAmount: totals.sgstAmount.toFixed(MONEY),
        igstAmount: totals.igstAmount.toFixed(MONEY),
        cessAmount: totals.cessAmount.toFixed(MONEY),
        totalTaxAmount: totals.totalTaxAmount.toFixed(MONEY),
        freightAmount: totals.freightAmount.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        invoiceTotal: totals.invoiceTotal.toFixed(MONEY),
        status: 'RECEIVED',
        notes: input.notes,
        createdBy,
      })
      .returning();

    if (!invoice) throw new Error('Failed to create purchase invoice');

    await tx.insert(purchaseInvoiceItems).values(
      input.items.map((item, index) => ({
        tenantId,
        purchaseInvoiceId: invoice.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        hsnSacCode: item.hsnSacCode,
        quantity: item.quantity.toFixed(QTY),
        uomId: item.uomId,
        unitRate: item.unitRate.toFixed(MONEY),
        discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
        discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
        taxableAmount: totals.lines[index]!.taxableAmount.toFixed(MONEY),
        taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
        cgstAmount: totals.lines[index]!.cgstAmount.toFixed(MONEY),
        sgstAmount: totals.lines[index]!.sgstAmount.toFixed(MONEY),
        igstAmount: totals.lines[index]!.igstAmount.toFixed(MONEY),
        cessPercent: (item.cessPercent ?? 0).toFixed(MONEY),
        cessAmount: totals.lines[index]!.cessAmount.toFixed(MONEY),
        lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
      })),
    );

    return invoice;
  });
}

export async function updateInvoice(tenantId: string, id: string, input: UpdateInvoiceInput, updatedBy: string) {
  const existing = await getInvoiceById(tenantId, id);
  if (!(INVOICE_EDITABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`An invoice in status ${existing.status} can no longer be edited`);
  }

  const supplierId = input.supplierId ?? existing.supplierId;
  const { isInterState, placeOfSupply } = await resolveInterState(tenantId, supplierId);

  return db.transaction(async (tx) => {
    const totals = input.items
      ? recalculateInvoiceTotals(
          input.items,
          isInterState,
          input.freightAmount ?? Number(existing.freightAmount),
          input.otherCharges ?? Number(existing.otherCharges),
        )
      : null;

    if (input.items && totals) {
      await tx
        .delete(purchaseInvoiceItems)
        .where(and(eq(purchaseInvoiceItems.purchaseInvoiceId, id), eq(purchaseInvoiceItems.tenantId, tenantId)));
      await tx.insert(purchaseInvoiceItems).values(
        input.items.map((item, index) => ({
          tenantId,
          purchaseInvoiceId: id,
          lineNumber: index + 1,
          productId: item.productId,
          description: item.description,
          hsnSacCode: item.hsnSacCode,
          quantity: item.quantity.toFixed(QTY),
          uomId: item.uomId,
          unitRate: item.unitRate.toFixed(MONEY),
          discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
          discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
          taxableAmount: totals.lines[index]!.taxableAmount.toFixed(MONEY),
          taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
          cgstAmount: totals.lines[index]!.cgstAmount.toFixed(MONEY),
          sgstAmount: totals.lines[index]!.sgstAmount.toFixed(MONEY),
          igstAmount: totals.lines[index]!.igstAmount.toFixed(MONEY),
          cessPercent: (item.cessPercent ?? 0).toFixed(MONEY),
          cessAmount: totals.lines[index]!.cessAmount.toFixed(MONEY),
          lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
        })),
      );
    }

    const [updated] = await tx
      .update(purchaseInvoices)
      .set({
        supplierId,
        supplierInvoiceNumber: input.supplierInvoiceNumber,
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate,
        warehouseId: input.warehouseId,
        invoiceTypeId: input.invoiceTypeId,
        currency: input.currency,
        paymentTerms: input.paymentTerms,
        creditDays: input.creditDays,
        placeOfSupply: input.placeOfSupply ?? placeOfSupply,
        isInterState: isInterState ? '1' : '0',
        notes: input.notes,
        ...(totals
          ? {
              grossAmount: totals.grossAmount.toFixed(MONEY),
              discountAmount: totals.discountAmount.toFixed(MONEY),
              taxableAmount: totals.taxableAmount.toFixed(MONEY),
              cgstAmount: totals.cgstAmount.toFixed(MONEY),
              sgstAmount: totals.sgstAmount.toFixed(MONEY),
              igstAmount: totals.igstAmount.toFixed(MONEY),
              cessAmount: totals.cessAmount.toFixed(MONEY),
              totalTaxAmount: totals.totalTaxAmount.toFixed(MONEY),
              freightAmount: totals.freightAmount.toFixed(MONEY),
              otherCharges: totals.otherCharges.toFixed(MONEY),
              roundOff: totals.roundOff.toFixed(MONEY),
              invoiceTotal: totals.invoiceTotal.toFixed(MONEY),
            }
          : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

/** Verification is the gate to payment — an unverified bill cannot be paid. */
export async function verifyInvoice(tenantId: string, id: string, userId: string) {
  const existing = await getInvoiceById(tenantId, id);
  if (existing.status !== 'RECEIVED' && existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a received invoice can be verified (current status: ${existing.status})`);
  }

  const [updated] = await db
    .update(purchaseInvoices)
    .set({ status: 'VERIFIED', verifiedAt: new Date(), verifiedById: userId, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/**
 * Records a payment and re-derives the invoice's status from the resulting
 * paid total. The increment is relative SQL so two concurrent payments cannot
 * lose one another.
 */
export async function recordPayment(tenantId: string, id: string, input: RecordPaymentInput, userId: string) {
  const existing = await getInvoiceById(tenantId, id);
  if (!(INVOICE_PAYABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`Payment can only be recorded against a verified invoice (current status: ${existing.status})`);
  }

  const outstanding = round2(Number(existing.invoiceTotal) - Number(existing.paidAmount));
  if (input.amount > outstanding) {
    throw new ConflictError(`Payment of ${input.amount} exceeds the ${outstanding} still outstanding on this invoice`);
  }

  return db.transaction(async (tx) => {
    // Lock the invoice row so a concurrent payment sees this one's effect.
    const [locked] = await tx
      .select()
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.tenantId, tenantId)))
      .for('update');
    if (!locked) throw new NotFoundError('Purchase invoice');

    const lockedOutstanding = round2(Number(locked.invoiceTotal) - Number(locked.paidAmount));
    if (input.amount > lockedOutstanding) {
      throw new ConflictError(`Payment of ${input.amount} exceeds the ${lockedOutstanding} still outstanding on this invoice`);
    }

    await tx.insert(purchaseInvoicePayments).values({
      tenantId,
      purchaseInvoiceId: id,
      paymentDate: input.paymentDate,
      amount: input.amount.toFixed(MONEY),
      method: input.method,
      referenceNumber: input.referenceNumber,
      remarks: input.remarks,
      createdBy: userId,
    });

    const newPaid = round2(Number(locked.paidAmount) + input.amount);
    const newStatus = derivePaymentStatus(Number(locked.invoiceTotal), newPaid, locked.status);

    const [updated] = await tx
      .update(purchaseInvoices)
      .set({
        paidAmount: sql`${purchaseInvoices.paidAmount} + ${input.amount.toFixed(MONEY)}`,
        status: newStatus as typeof locked.status,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function cancelInvoice(tenantId: string, id: string, input: CancelInvoiceInput, userId: string) {
  const existing = await getInvoiceById(tenantId, id);
  if (existing.status === 'CANCELLED') throw new ConflictError('This invoice is already cancelled');
  if (Number(existing.paidAmount) > 0) {
    throw new ConflictError('An invoice with payments recorded against it cannot be cancelled — reverse the payments first');
  }

  const [updated] = await db
    .update(purchaseInvoices)
    .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: input.reason, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/** Pre-fills an invoice from a posted goods receipt — the usual way one is raised. */
export async function getGrnForInvoicing(tenantId: string, grnId: string) {
  const grn = await db.query.goodsReceiptNotes.findFirst({
    where: and(eq(goodsReceiptNotes.id, grnId), eq(goodsReceiptNotes.tenantId, tenantId), isNull(goodsReceiptNotes.deletedAt)),
  });
  if (!grn) throw new NotFoundError('Goods receipt note');
  if (grn.status !== 'POSTED') throw new ConflictError('Only a posted goods receipt can be invoiced');

  const existing = await db.query.purchaseInvoices.findFirst({
    where: and(eq(purchaseInvoices.tenantId, tenantId), eq(purchaseInvoices.grnId, grnId), notDeleted()),
  });

  const lines = await db
    .select({
      productId: grnItems.productId,
      productName: products.productName,
      sku: products.sku,
      hsnSacCode: products.hsnSacCode,
      // Only accepted units are billable — rejected and damaged goods were never taken.
      quantity: grnItems.acceptedQuantity,
      unitRate: grnItems.unitRate,
    })
    .from(grnItems)
    .innerJoin(products, eq(products.id, grnItems.productId))
    .where(and(eq(grnItems.grnId, grnId), eq(grnItems.tenantId, tenantId), sql`${grnItems.acceptedQuantity} > 0`))
    .orderBy(asc(grnItems.lineNumber));

  return {
    grn: {
      id: grn.id,
      grnNumber: grn.grnNumber,
      grnDate: grn.grnDate,
      supplierId: grn.supplierId,
      purchaseOrderId: grn.purchaseOrderId,
      warehouseId: grn.warehouseId,
      supplierInvoiceNumber: grn.supplierInvoiceNumber,
    },
    alreadyInvoicedAs: existing?.invoiceNumber ?? null,
    lines,
  };
}

/** Posted receipts with no invoice yet — the "to be billed" worklist. */
export async function getUninvoicedGrns(tenantId: string) {
  return db
    .select({
      id: goodsReceiptNotes.id,
      grnNumber: goodsReceiptNotes.grnNumber,
      grnDate: goodsReceiptNotes.grnDate,
      supplierId: goodsReceiptNotes.supplierId,
      supplierName: suppliers.supplierName,
      totalValue: goodsReceiptNotes.totalValue,
    })
    .from(goodsReceiptNotes)
    .innerJoin(suppliers, eq(suppliers.id, goodsReceiptNotes.supplierId))
    .where(
      and(
        eq(goodsReceiptNotes.tenantId, tenantId),
        isNull(goodsReceiptNotes.deletedAt),
        eq(goodsReceiptNotes.status, 'POSTED'),
        sql`not exists (
          select 1 from ${purchaseInvoices}
          where ${purchaseInvoices.grnId} = ${goodsReceiptNotes.id}
            and ${purchaseInvoices.deletedAt} is null
        )`,
      ),
    )
    .orderBy(desc(goodsReceiptNotes.grnDate));
}

/** Per-supplier balance owed — the figure the purchase dashboard reports. */
export async function getSupplierOutstanding(tenantId: string) {
  const rows = await db
    .select({
      supplierId: purchaseInvoices.supplierId,
      supplierName: suppliers.supplierName,
      invoiceCount: count(),
      invoiced: sql<string>`coalesce(sum(${purchaseInvoices.invoiceTotal}), 0)`,
      paid: sql<string>`coalesce(sum(${purchaseInvoices.paidAmount}), 0)`,
      outstanding: sql<string>`coalesce(sum(${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount}), 0)`,
      overdue: sql<string>`coalesce(sum(case when ${purchaseInvoices.dueDate} is not null and ${purchaseInvoices.dueDate} < current_date then ${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount} else 0 end), 0)`,
    })
    .from(purchaseInvoices)
    .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
    .where(
      and(
        eq(purchaseInvoices.tenantId, tenantId),
        notDeleted(),
        sql`${purchaseInvoices.status} not in ('DRAFT', 'CANCELLED')`,
        sql`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount} > 0`,
      ),
    )
    .groupBy(purchaseInvoices.supplierId, suppliers.supplierName)
    .orderBy(desc(sql`sum(${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount})`));

  return rows.map((r) => ({
    supplierId: r.supplierId,
    supplierName: r.supplierName,
    invoiceCount: r.invoiceCount,
    invoiced: Number(r.invoiced),
    paid: Number(r.paid),
    outstanding: Number(r.outstanding),
    overdue: Number(r.overdue),
  }));
}