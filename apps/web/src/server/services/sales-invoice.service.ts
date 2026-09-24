import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import {
  SALES_INVOICE_PAYABLE_STATUSES,
  type CancelSalesInvoiceInput,
  type CreateSalesInvoiceInput,
  type RecordSalesPaymentInput,
  type SalesInvoiceListQuery,
} from '@pon/shared';
import {
  customers,
  db,
  deliveries,
  deliveryItems,
  products,
  saleOrders,
  salesInvoiceItems,
  salesInvoicePayments,
  salesInvoices,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { getCompanyHeader, getPrintCustomer } from './company-header.service';
import { recalculateSalesTotals } from './sales-calc.service';

function notDeleted() {
  return isNull(salesInvoices.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Payment state is always derived from the amounts, never set directly. */
function derivePaymentStatus(invoiceTotal: number, paidAmount: number, current: string): string {
  if (current === 'CANCELLED' || current === 'DRAFT') return current;
  if (paidAmount <= 0) return 'ISSUED';
  return paidAmount >= invoiceTotal ? 'PAID' : 'PARTIALLY_PAID';
}

export async function listInvoices(tenantId: string, query: SalesInvoiceListQuery) {
  const conditions = [eq(salesInvoices.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(ilike(salesInvoices.invoiceNumber, `%${query.search}%`), ilike(customers.customerName, `%${query.search}%`))!,
    );
  }
  if (query.status) conditions.push(eq(salesInvoices.status, query.status));
  if (query.customerId) conditions.push(eq(salesInvoices.customerId, query.customerId));
  if (query.saleOrderId) conditions.push(eq(salesInvoices.saleOrderId, query.saleOrderId));
  if (query.dateFrom) conditions.push(gte(salesInvoices.invoiceDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(salesInvoices.invoiceDate, query.dateTo));
  if (query.outstandingOnly) {
    conditions.push(sql`${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount} > 0`);
    conditions.push(sql`${salesInvoices.status} not in ('DRAFT', 'CANCELLED')`);
  }
  if (query.overdueOnly) {
    conditions.push(sql`${salesInvoices.dueDate} is not null and ${salesInvoices.dueDate} < current_date`);
    conditions.push(sql`${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount} > 0`);
    conditions.push(sql`${salesInvoices.status} not in ('DRAFT', 'CANCELLED')`);
  }
  const where = and(...conditions);

  const sortColumn = {
    invoiceNumber: salesInvoices.invoiceNumber,
    invoiceDate: salesInvoices.invoiceDate,
    dueDate: salesInvoices.dueDate,
    invoiceTotal: salesInvoices.invoiceTotal,
    status: salesInvoices.status,
    createdAt: salesInvoices.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: salesInvoices.id,
        invoiceNumber: salesInvoices.invoiceNumber,
        invoiceDate: salesInvoices.invoiceDate,
        dueDate: salesInvoices.dueDate,
        customerId: salesInvoices.customerId,
        customerName: customers.customerName,
        saleOrderId: salesInvoices.saleOrderId,
        orderNumber: saleOrders.orderNumber,
        deliveryId: salesInvoices.deliveryId,
        invoiceTotal: salesInvoices.invoiceTotal,
        paidAmount: salesInvoices.paidAmount,
        outstandingAmount: sql<string>`${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount}`,
        status: salesInvoices.status,
        createdAt: salesInvoices.createdAt,
      })
      .from(salesInvoices)
      .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
      .innerJoin(saleOrders, eq(saleOrders.id, salesInvoices.saleOrderId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(salesInvoices)
      .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getInvoiceById(tenantId: string, id: string) {
  const [invoice] = await db
    .select({
      id: salesInvoices.id,
      tenantId: salesInvoices.tenantId,
      invoiceNumber: salesInvoices.invoiceNumber,
      invoiceDate: salesInvoices.invoiceDate,
      dueDate: salesInvoices.dueDate,
      customerId: salesInvoices.customerId,
      customerName: customers.customerName,
      divisionId: salesInvoices.divisionId,
      saleOrderId: salesInvoices.saleOrderId,
      orderNumber: saleOrders.orderNumber,
      deliveryId: salesInvoices.deliveryId,
      createdBy: salesInvoices.createdBy,
      subtotal: salesInvoices.subtotal,
      orderDiscountPercent: salesInvoices.orderDiscountPercent,
      orderDiscountAmount: salesInvoices.orderDiscountAmount,
      taxAmount: salesInvoices.taxAmount,
      shippingCharge: salesInvoices.shippingCharge,
      otherCharges: salesInvoices.otherCharges,
      roundOff: salesInvoices.roundOff,
      invoiceTotal: salesInvoices.invoiceTotal,
      paidAmount: salesInvoices.paidAmount,
      status: salesInvoices.status,
      cancelledAt: salesInvoices.cancelledAt,
      cancelReason: salesInvoices.cancelReason,
      notes: salesInvoices.notes,
      createdAt: salesInvoices.createdAt,
    })
    .from(salesInvoices)
    .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
    .innerJoin(saleOrders, eq(saleOrders.id, salesInvoices.saleOrderId))
    .where(and(eq(salesInvoices.id, id), eq(salesInvoices.tenantId, tenantId), notDeleted()));
  if (!invoice) throw new NotFoundError('Sales invoice');

  const [items, payments] = await Promise.all([
    db
      .select({
        id: salesInvoiceItems.id,
        lineNumber: salesInvoiceItems.lineNumber,
        productId: salesInvoiceItems.productId,
        productName: products.productName,
        sku: products.sku,
        description: salesInvoiceItems.description,
        quantity: salesInvoiceItems.quantity,
        uomId: salesInvoiceItems.uomId,
        unitRate: salesInvoiceItems.unitRate,
        discountPercent: salesInvoiceItems.discountPercent,
        discountAmount: salesInvoiceItems.discountAmount,
        taxGroupId: salesInvoiceItems.taxGroupId,
        taxPercent: salesInvoiceItems.taxPercent,
        taxAmount: salesInvoiceItems.taxAmount,
        lineTotal: salesInvoiceItems.lineTotal,
      })
      .from(salesInvoiceItems)
      .innerJoin(products, eq(products.id, salesInvoiceItems.productId))
      .where(and(eq(salesInvoiceItems.salesInvoiceId, id), eq(salesInvoiceItems.tenantId, tenantId)))
      .orderBy(asc(salesInvoiceItems.lineNumber)),
    db
      .select()
      .from(salesInvoicePayments)
      .where(and(eq(salesInvoicePayments.salesInvoiceId, id), eq(salesInvoicePayments.tenantId, tenantId)))
      .orderBy(asc(salesInvoicePayments.paymentDate)),
  ]);

  const outstandingAmount = round2(Number(invoice.invoiceTotal) - Number(invoice.paidAmount));
  const [customer, company] = await Promise.all([getPrintCustomer(invoice.customerId), getCompanyHeader(tenantId)]);

  return { ...invoice, outstandingAmount: outstandingAmount.toFixed(MONEY), items, payments, customer, company };
}

/**
 * Creates AND issues a sales invoice in one atomic transaction — the same
 * immutable-on-post philosophy as Delivery/GRN, not Purchase Invoice's more
 * mutable draft-then-verify flow. Reuses recalculateSalesTotals() rather
 * than a second totals implementation.
 */
export async function createAndIssueSalesInvoice(tenantId: string, input: CreateSalesInvoiceInput, createdBy: string) {
  const order = await db.query.saleOrders.findFirst({
    where: and(eq(saleOrders.id, input.saleOrderId), eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt)),
  });
  if (!order) throw new NotFoundError('Sale order');

  let deliverableByProduct: Map<string, number> | null = null;

  if (input.deliveryId) {
    const delivery = await db.query.deliveries.findFirst({
      where: and(eq(deliveries.id, input.deliveryId), eq(deliveries.tenantId, tenantId), isNull(deliveries.deletedAt)),
    });
    if (!delivery) throw new NotFoundError('Delivery');
    if (delivery.saleOrderId !== order.id) throw new ConflictError('That delivery does not belong to this sale order');

    // A delivery may only be invoiced once — otherwise the same shipment creates two receivables.
    const existing = await db.query.salesInvoices.findFirst({
      where: and(eq(salesInvoices.tenantId, tenantId), eq(salesInvoices.deliveryId, input.deliveryId), notDeleted()),
    });
    if (existing) {
      throw new ConflictError(`That delivery has already been invoiced as ${existing.invoiceNumber}`);
    }

    const lines = await db
      .select({ productId: deliveryItems.productId, deliveredQuantity: deliveryItems.deliveredQuantity })
      .from(deliveryItems)
      .where(and(eq(deliveryItems.deliveryId, input.deliveryId), eq(deliveryItems.tenantId, tenantId)));
    deliverableByProduct = new Map();
    for (const line of lines) {
      deliverableByProduct.set(line.productId, (deliverableByProduct.get(line.productId) ?? 0) + Number(line.deliveredQuantity));
    }
  }

  // Per-line cap against what was actually delivered — the one guard Purchase Invoice doesn't have.
  if (deliverableByProduct) {
    for (const item of input.items) {
      const deliverable = deliverableByProduct.get(item.productId) ?? 0;
      if (item.quantity > deliverable) {
        throw new ConflictError(`Cannot invoice ${item.quantity} — only ${deliverable} was delivered for this product on that delivery`);
      }
    }
  }

  const totals = recalculateSalesTotals(input.items, input.orderDiscountPercent, input.shippingCharge, input.otherCharges);

  return db.transaction(async (tx) => {
    const invoiceNumber = await allocateDocumentNumber(tx, tenantId, 'SALES_INVOICE');

    const [invoice] = await tx
      .insert(salesInvoices)
      .values({
        tenantId,
        invoiceNumber,
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate,
        customerId: order.customerId,
        divisionId: order.divisionId,
        saleOrderId: order.id,
        deliveryId: input.deliveryId,
        subtotal: totals.subtotal.toFixed(MONEY),
        orderDiscountPercent: input.orderDiscountPercent.toFixed(MONEY),
        orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        shippingCharge: totals.shippingCharge.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        invoiceTotal: totals.grandTotal.toFixed(MONEY),
        status: 'ISSUED',
        notes: input.notes,
        createdBy,
      })
      .returning();
    if (!invoice) throw new Error('Failed to create sales invoice');

    await tx.insert(salesInvoiceItems).values(
      input.items.map((item, index) => ({
        tenantId,
        salesInvoiceId: invoice.id,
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

    return invoice;
  });
}

/**
 * Records a payment and re-derives the invoice's status from the resulting
 * paid total. The increment is relative SQL so two concurrent payments
 * cannot lose one another.
 */
export async function recordPayment(tenantId: string, id: string, input: RecordSalesPaymentInput, userId: string) {
  const existing = await getInvoiceById(tenantId, id);
  if (!(SALES_INVOICE_PAYABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`Payment can only be recorded against an issued invoice (current status: ${existing.status})`);
  }

  const outstanding = round2(Number(existing.invoiceTotal) - Number(existing.paidAmount));
  if (input.amount > outstanding) {
    throw new ConflictError(`Payment of ${input.amount} exceeds the ${outstanding} still outstanding on this invoice`);
  }

  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(salesInvoices)
      .where(and(eq(salesInvoices.id, id), eq(salesInvoices.tenantId, tenantId)))
      .for('update');
    if (!locked) throw new NotFoundError('Sales invoice');

    const lockedOutstanding = round2(Number(locked.invoiceTotal) - Number(locked.paidAmount));
    if (input.amount > lockedOutstanding) {
      throw new ConflictError(`Payment of ${input.amount} exceeds the ${lockedOutstanding} still outstanding on this invoice`);
    }

    await tx.insert(salesInvoicePayments).values({
      tenantId,
      salesInvoiceId: id,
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
      .update(salesInvoices)
      .set({
        paidAmount: sql`${salesInvoices.paidAmount} + ${input.amount.toFixed(MONEY)}`,
        status: newStatus as typeof locked.status,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(salesInvoices.id, id), eq(salesInvoices.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function cancelInvoice(tenantId: string, id: string, input: CancelSalesInvoiceInput, userId: string) {
  const existing = await getInvoiceById(tenantId, id);
  if (existing.status === 'CANCELLED') throw new ConflictError('This invoice is already cancelled');
  if (Number(existing.paidAmount) > 0) {
    throw new ConflictError('An invoice with payments recorded against it cannot be cancelled — reverse the payments first');
  }

  const [updated] = await db
    .update(salesInvoices)
    .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: input.reason, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(salesInvoices.id, id), eq(salesInvoices.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/** Pre-fills an invoice from a posted delivery — the usual way one is raised. */
export async function getDeliveryForInvoicing(tenantId: string, deliveryId: string) {
  const delivery = await db.query.deliveries.findFirst({
    where: and(eq(deliveries.id, deliveryId), eq(deliveries.tenantId, tenantId), isNull(deliveries.deletedAt)),
  });
  if (!delivery) throw new NotFoundError('Delivery');
  if (delivery.status !== 'POSTED') throw new ConflictError('Only a posted delivery can be invoiced');

  const existing = await db.query.salesInvoices.findFirst({
    where: and(eq(salesInvoices.tenantId, tenantId), eq(salesInvoices.deliveryId, deliveryId), notDeleted()),
  });

  const lines = await db
    .select({
      productId: deliveryItems.productId,
      productName: products.productName,
      sku: products.sku,
      quantity: deliveryItems.deliveredQuantity,
      unitRate: deliveryItems.unitRate,
    })
    .from(deliveryItems)
    .innerJoin(products, eq(products.id, deliveryItems.productId))
    .where(and(eq(deliveryItems.deliveryId, deliveryId), eq(deliveryItems.tenantId, tenantId)))
    .orderBy(asc(deliveryItems.lineNumber));

  return {
    delivery: { id: delivery.id, deliveryNumber: delivery.deliveryNumber, deliveryDate: delivery.deliveryDate, saleOrderId: delivery.saleOrderId },
    alreadyInvoicedAs: existing?.invoiceNumber ?? null,
    lines,
  };
}

/** Posted deliveries with no invoice yet — the "to be billed" worklist. */
export async function getUninvoicedDeliveries(tenantId: string) {
  return db
    .select({
      id: deliveries.id,
      deliveryNumber: deliveries.deliveryNumber,
      deliveryDate: deliveries.deliveryDate,
      saleOrderId: deliveries.saleOrderId,
      orderNumber: saleOrders.orderNumber,
      customerId: saleOrders.customerId,
      customerName: customers.customerName,
      totalValue: deliveries.totalValue,
    })
    .from(deliveries)
    .innerJoin(saleOrders, eq(saleOrders.id, deliveries.saleOrderId))
    .innerJoin(customers, eq(customers.id, saleOrders.customerId))
    .where(
      and(
        eq(deliveries.tenantId, tenantId),
        isNull(deliveries.deletedAt),
        eq(deliveries.status, 'POSTED'),
        sql`not exists (
          select 1 from ${salesInvoices}
          where ${salesInvoices.deliveryId} = ${deliveries.id}
            and ${salesInvoices.deletedAt} is null
        )`,
      ),
    )
    .orderBy(desc(deliveries.deliveryDate));
}

/** Per-customer balance owed — the figure a future sales dashboard would report. */
export async function getCustomerOutstanding(tenantId: string) {
  const rows = await db
    .select({
      customerId: salesInvoices.customerId,
      customerName: customers.customerName,
      invoiceCount: count(),
      invoiced: sql<string>`coalesce(sum(${salesInvoices.invoiceTotal}), 0)`,
      paid: sql<string>`coalesce(sum(${salesInvoices.paidAmount}), 0)`,
      outstanding: sql<string>`coalesce(sum(${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount}), 0)`,
      overdue: sql<string>`coalesce(sum(case when ${salesInvoices.dueDate} is not null and ${salesInvoices.dueDate} < current_date then ${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount} else 0 end), 0)`,
    })
    .from(salesInvoices)
    .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
    .where(
      and(
        eq(salesInvoices.tenantId, tenantId),
        notDeleted(),
        sql`${salesInvoices.status} not in ('DRAFT', 'CANCELLED')`,
        sql`${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount} > 0`,
      ),
    )
    .groupBy(salesInvoices.customerId, customers.customerName)
    .orderBy(desc(sql`sum(${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount})`));

  return rows.map((r) => ({
    customerId: r.customerId,
    customerName: r.customerName,
    invoiceCount: r.invoiceCount,
    invoiced: Number(r.invoiced),
    paid: Number(r.paid),
    outstanding: Number(r.outstanding),
    overdue: Number(r.overdue),
  }));
}
