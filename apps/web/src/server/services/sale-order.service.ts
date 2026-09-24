import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import {
  PERMISSIONS,
  SALE_ORDER_EDITABLE_STATUSES,
  type ApproveSaleOrderInput,
  type ConvertSalesQuotationInput,
  type CreateSaleOrderInput,
  type SaleOrderListQuery,
  type UpdateSaleOrderInput,
} from '@pon/shared';
import {
  customerDivisions,
  customers,
  db,
  deliveries,
  deliveryTypes,
  opportunities,
  paymentTermsMaster,
  products,
  quotationNegotiations,
  quotationRevisions,
  proposals,
  quotations,
  saleOrderApprovals,
  salesInvoices,
  transporters,
  vehicles,
  saleOrderItems,
  saleOrderOpportunities,
  saleOrders,
  saleOrderStatusHistory,
  warehouses,
} from '../db';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/http';
import { hasPermission } from '../middleware/require-permission';
import { allocateDocumentNumber } from './document-numbering.service';
import { getCompanyHeader, getPrintCustomer } from './company-header.service';
import { lockBalancesInOrder, NegativeStockError, releaseReservedStock, reserveStock } from './inventory.service';
import { getSalesQuotationById } from './sales-quotation.service';
import { recalculateSalesTotals } from './sales-calc.service';
import { resolvePrices } from './pricing.service';
import { assertSalesLinesValid, assertSalesReferencesValid } from './sales-validation.service';
import { assertWarehouseTypeAllowsTransaction } from './warehouse.service';
import { assertWarehouseInScope, getWarehouseScope } from './warehouse-scope.service';
import { getActiveRevision } from './quotation-revision.service';
import type { DbLike } from './number-series.service';

function notDeleted() {
  return isNull(saleOrders.deletedAt);
}

const MONEY = 2;
const QTY = 4;

/**
 * Same two-tier shape as purchase-order.service.ts's requiredApprovalLevels,
 * but starting at 0 — a Sale Order genuinely has a "no approval needed" path
 * ("Pending Approval (if required)" per spec §7), unlike a Purchase Order
 * which always requires at least one level today.
 */
export function requiredApprovalLevels(grandTotal: number): number {
  if (grandTotal > 500_000) return 2;
  if (grandTotal >= 50_000) return 1;
  return 0;
}

/**
 * The contractual/print-only fields shared by create and update — customer PO
 * references, compliance flags, schedule wording, party blocks. None of these
 * feed the totals engine; they exist because a real sale order is a document
 * as well as a transaction, and reprinting one years later has to show what
 * was agreed.
 *
 * Returns only the keys actually present on `input`, so an update payload that
 * omits a field leaves it untouched rather than nulling it.
 */
function documentFieldValues(input: Partial<CreateSaleOrderInput & UpdateSaleOrderInput>) {
  const pick = <K extends string>(key: K, value: unknown) => (value === undefined ? {} : { [key]: value });
  return {
    ...pick('billToParty', input.billToParty),
    ...pick('shipToParty', input.shipToParty),
    ...pick('customerPoNumber', input.customerPoNumber),
    ...pick('customerPoDate', input.customerPoDate || undefined),
    ...pick('enquiryNumber', input.enquiryNumber),
    ...pick('enquiryDate', input.enquiryDate || undefined),
    ...pick('amendmentReference', input.amendmentReference),
    ...pick('deliveryTypeId', input.deliveryTypeId),
    ...pick('poScheduleDate', input.poScheduleDate),
    ...pick('commitmentDate', input.commitmentDate || undefined),
    ...pick('deliveryTerm', input.deliveryTerm),
    ...pick('pbgPsdRequired', input.pbgPsdRequired),
    ...pick('ldApplicable', input.ldApplicable),
    ...pick('rmClearanceRequired', input.rmClearanceRequired),
    ...pick('pdiRequired', input.pdiRequired),
    ...pick('faiRequired', input.faiRequired),
    ...pick('warrantyTerms', input.warrantyTerms),
    ...pick('drawingApprovalDate', input.drawingApprovalDate || undefined),
    ...pick('swoNumber', input.swoNumber),
    ...pick('swoScheduleDate', input.swoScheduleDate || undefined),
    ...pick('pwoNumber', input.pwoNumber),
    ...pick('pwoScheduleDate', input.pwoScheduleDate || undefined),
    ...pick('dapNumber', input.dapNumber),
    ...pick('freightPercent', input.freightPercent?.toFixed(MONEY)),
    ...pick('freightTaxPercent', input.freightTaxPercent?.toFixed(MONEY)),
    ...pick('proformaInvoiceNumber', input.proformaInvoiceNumber),
    ...pick('proformaInvoiceDate', input.proformaInvoiceDate || undefined),
    ...pick('checkedBy', input.checkedBy),
  };
}

/**
 * Freight quoted as a percentage resolves to the amount the totals engine
 * uses. An explicit `shippingCharge` still wins — the percentage is a
 * convenience for how freight is negotiated, not a second source of truth.
 *
 * `taxableGoodsSubtotal` must be the PRE-TAX goods value. Using the
 * tax-inclusive subtotal inflates the freight by the goods' own tax rate —
 * reconciled against a real customer order where 5% freight on ₹1,16,700 is
 * ₹5,835, not ₹6,126.75.
 */
function resolveFreight(input: { freightPercent?: number; shippingCharge?: number }, taxableGoodsSubtotal: number): number {
  if (input.shippingCharge) return input.shippingCharge;
  if (input.freightPercent) return Math.round(((taxableGoodsSubtotal * input.freightPercent) / 100) * 100) / 100;
  return 0;
}

export async function logStatusChange(
  tx: DbLike,
  tenantId: string,
  saleOrderId: string,
  fromStatus: string | null,
  toStatus: string,
  changedBy: string,
  remarks?: string,
): Promise<void> {
  await tx.insert(saleOrderStatusHistory).values({ tenantId, saleOrderId, fromStatus, toStatus, changedBy, remarks });
}

export async function listSaleOrders(tenantId: string, query: SaleOrderListQuery) {
  const conditions = [eq(saleOrders.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(or(ilike(saleOrders.orderNumber, `%${query.search}%`), ilike(customers.customerName, `%${query.search}%`))!);
  }
  if (query.status) conditions.push(eq(saleOrders.status, query.status));
  if (query.customerId) conditions.push(eq(saleOrders.customerId, query.customerId));
  if (query.warehouseId) conditions.push(eq(saleOrders.warehouseId, query.warehouseId));
  if (query.sourceOpportunityId) {
    // Matches both the legacy single column and the many-to-many links, so an
    // order consolidating several enquiries shows under every one of them.
    conditions.push(
      or(
        eq(saleOrders.sourceOpportunityId, query.sourceOpportunityId),
        sql`exists (
          select 1 from sale_order_opportunities soo
          where soo.sale_order_id = ${saleOrders.id} and soo.opportunity_id = ${query.sourceOpportunityId}
        )`,
      )!,
    );
  }
  if (query.dateFrom) conditions.push(gte(saleOrders.orderDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(saleOrders.orderDate, query.dateTo));

  const scope = getWarehouseScope();
  if (!scope.unrestricted) conditions.push(inArray(saleOrders.warehouseId, scope.warehouseIds));
  const where = and(...conditions);

  const sortColumn = {
    orderNumber: saleOrders.orderNumber,
    orderDate: saleOrders.orderDate,
    grandTotal: saleOrders.grandTotal,
    status: saleOrders.status,
    createdAt: saleOrders.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: saleOrders.id,
        orderNumber: saleOrders.orderNumber,
        orderDate: saleOrders.orderDate,
        expectedDeliveryDate: saleOrders.expectedDeliveryDate,
        customerId: saleOrders.customerId,
        customerName: customers.customerName,
        warehouseId: saleOrders.warehouseId,
        warehouseName: warehouses.name,
        grandTotal: saleOrders.grandTotal,
        status: saleOrders.status,
        createdAt: saleOrders.createdAt,
      })
      .from(saleOrders)
      .innerJoin(customers, eq(customers.id, saleOrders.customerId))
      .innerJoin(warehouses, eq(warehouses.id, saleOrders.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(saleOrders).innerJoin(customers, eq(customers.id, saleOrders.customerId)).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getSaleOrderById(tenantId: string, id: string) {
  const order = await db.query.saleOrders.findFirst({
    where: and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId), notDeleted()),
  });
  if (!order) throw new NotFoundError('Sale order');
  assertWarehouseInScope(order.warehouseId);

  const [items, approvals, statusHistory] = await Promise.all([
    db
      .select({
        id: saleOrderItems.id,
        lineNumber: saleOrderItems.lineNumber,
        productId: saleOrderItems.productId,
        productName: products.productName,
        sku: products.sku,
        /** Printed as the "MPN NO" column — the customer-facing part number. */
        mpnNumber: products.mpnNumber,
        description: saleOrderItems.description,
        warehouseId: saleOrderItems.warehouseId,
        quantity: saleOrderItems.quantity,
        uomId: saleOrderItems.uomId,
        unitRate: saleOrderItems.unitRate,
        discountPercent: saleOrderItems.discountPercent,
        discountAmount: saleOrderItems.discountAmount,
        taxGroupId: saleOrderItems.taxGroupId,
        taxPercent: saleOrderItems.taxPercent,
        taxAmount: saleOrderItems.taxAmount,
        lineTotal: saleOrderItems.lineTotal,
        reservedQuantity: saleOrderItems.reservedQuantity,
        dispatchedQuantity: saleOrderItems.dispatchedQuantity,
        isBackordered: saleOrderItems.isBackordered,
      })
      .from(saleOrderItems)
      .innerJoin(products, eq(products.id, saleOrderItems.productId))
      .where(and(eq(saleOrderItems.saleOrderId, id), eq(saleOrderItems.tenantId, tenantId)))
      .orderBy(asc(saleOrderItems.lineNumber)),
    db
      .select()
      .from(saleOrderApprovals)
      .where(and(eq(saleOrderApprovals.saleOrderId, id), eq(saleOrderApprovals.tenantId, tenantId)))
      .orderBy(asc(saleOrderApprovals.decidedAt)),
    db
      .select()
      .from(saleOrderStatusHistory)
      .where(and(eq(saleOrderStatusHistory.saleOrderId, id), eq(saleOrderStatusHistory.tenantId, tenantId)))
      .orderBy(asc(saleOrderStatusHistory.changedAt)),
  ]);

  const [customer, company, sourceOpportunities] = await Promise.all([
    getPrintCustomer(order.customerId),
    getCompanyHeader(tenantId),
    // Every enquiry this order fulfils — one order may consolidate several.
    db
      .select({
        id: opportunities.id,
        opportunityNumber: opportunities.opportunityNumber,
        opportunityName: opportunities.opportunityName,
      })
      .from(saleOrderOpportunities)
      .innerJoin(opportunities, eq(opportunities.id, saleOrderOpportunities.opportunityId))
      .where(and(eq(saleOrderOpportunities.saleOrderId, id), eq(saleOrderOpportunities.tenantId, tenantId)))
      .orderBy(asc(opportunities.opportunityNumber)),
  ]);

  const [documentRefs, commercialHistory] = await Promise.all([
    getOrderDocumentRefs(tenantId, order),
    getCommercialHistory(tenantId, order),
  ]);

  return { ...order, items, approvals, statusHistory, customer, company, sourceOpportunities, ...documentRefs, commercialHistory };
}

/**
 * The commercial chain behind an order — proposal, quotation, every revision
 * of it, and the negotiation that produced the final one (spec §25).
 *
 * Assembled by following the provenance ids the order already carries rather
 * than by storing a second copy of the chain: each link is a fact one of
 * those documents owns, and re-deriving it keeps the order from going stale
 * when, say, a further revision is cut.
 */
async function getCommercialHistory(tenantId: string, order: typeof saleOrders.$inferSelect) {
  if (!order.sourceQuotationId) return null;

  const [quotation, revisions, negotiation, proposal] = await Promise.all([
    db
      .select({ id: quotations.id, quotationNumber: quotations.quotationNumber, quotationDate: quotations.quotationDate, grandTotal: quotations.grandTotal })
      .from(quotations)
      .where(and(eq(quotations.id, order.sourceQuotationId), eq(quotations.tenantId, tenantId)))
      .limit(1),
    db
      .select({
        id: quotationRevisions.id,
        revisionNumber: quotationRevisions.revisionNumber,
        reason: quotationRevisions.reason,
        grandTotal: quotationRevisions.grandTotal,
        status: quotationRevisions.status,
        createdAt: quotationRevisions.createdAt,
      })
      .from(quotationRevisions)
      .where(and(eq(quotationRevisions.quotationId, order.sourceQuotationId), eq(quotationRevisions.tenantId, tenantId)))
      .orderBy(asc(quotationRevisions.revisionNumber)),
    order.sourceNegotiationId
      ? db
          .select({
            id: quotationNegotiations.id,
            negotiationNumber: quotationNegotiations.negotiationNumber,
            status: quotationNegotiations.status,
            currentOffer: quotationNegotiations.currentOffer,
            proposedPrice: quotationNegotiations.proposedPrice,
          })
          .from(quotationNegotiations)
          .where(and(eq(quotationNegotiations.id, order.sourceNegotiationId), eq(quotationNegotiations.tenantId, tenantId)))
          .limit(1)
      : Promise.resolve([]),
    // The proposal, if this quotation was raised from one — the link runs
    // proposal -> quotation, so it is found from the quotation's own id.
    db
      .select({ id: proposals.id, proposalNumber: proposals.proposalNumber, status: proposals.status })
      .from(proposals)
      .where(and(eq(proposals.convertedToQuotationId, order.sourceQuotationId), eq(proposals.tenantId, tenantId), isNull(proposals.deletedAt)))
      .limit(1),
  ]);

  const converted = revisions.find((r) => r.id === order.sourceQuotationRevisionId) ?? null;
  return {
    proposal: proposal[0] ?? null,
    quotation: quotation[0] ?? null,
    revisions,
    negotiation: negotiation[0] ?? null,
    /** The exact revision this order was converted from — spec §9's "use Rev 03 values, not the original". */
    convertedRevisionNumber: converted?.revisionNumber ?? null,
  };
}

/**
 * The downstream facts a printed sale order carries — invoice number, e-way
 * bill, transport and QC sign-off — read back from the Delivery and Invoice
 * records that actually own them.
 *
 * The customer's physical order sheet doubles as a job jacket, accumulating
 * these as the job progresses. Copying them onto `sale_orders` would duplicate
 * data that already has a home and would go stale the moment a second
 * consignment shipped, so they are joined at print time instead. The most
 * recent delivery/invoice wins, which is what a single-consignment order —
 * the common case — needs.
 */
async function getOrderDocumentRefs(tenantId: string, order: typeof saleOrders.$inferSelect) {
  const [quotation, deliveryType, paymentTerm, latestDelivery, latestInvoice] = await Promise.all([
    order.sourceQuotationId
      ? db
          .select({ quotationNumber: quotations.quotationNumber, quotationDate: quotations.quotationDate })
          .from(quotations)
          .where(and(eq(quotations.id, order.sourceQuotationId), eq(quotations.tenantId, tenantId)))
          .limit(1)
      : Promise.resolve([]),
    order.deliveryTypeId
      ? db.select({ name: deliveryTypes.name }).from(deliveryTypes).where(eq(deliveryTypes.id, order.deliveryTypeId)).limit(1)
      : Promise.resolve([]),
    order.paymentTermId
      ? db.select({ name: paymentTermsMaster.name }).from(paymentTermsMaster).where(eq(paymentTermsMaster.id, order.paymentTermId)).limit(1)
      : Promise.resolve([]),
    db
      .select({
        deliveryDate: deliveries.deliveryDate,
        docketNumber: deliveries.docketNumber,
        trackingNumber: deliveries.trackingNumber,
        ewayBillNumber: deliveries.ewayBillNumber,
        qcReportDate: deliveries.qcReportDate,
        qcVerifiedBy: deliveries.qcVerifiedBy,
        transporterName: transporters.name,
        vehicleNumber: vehicles.vehicleNumber,
      })
      .from(deliveries)
      .leftJoin(transporters, eq(transporters.id, deliveries.transporterId))
      .leftJoin(vehicles, eq(vehicles.id, deliveries.vehicleId))
      .where(and(eq(deliveries.saleOrderId, order.id), eq(deliveries.tenantId, tenantId), isNull(deliveries.deletedAt)))
      .orderBy(desc(deliveries.deliveryDate))
      .limit(1),
    db
      .select({ invoiceNumber: salesInvoices.invoiceNumber, invoiceDate: salesInvoices.invoiceDate, paidAmount: salesInvoices.paidAmount })
      .from(salesInvoices)
      .where(and(eq(salesInvoices.saleOrderId, order.id), eq(salesInvoices.tenantId, tenantId), isNull(salesInvoices.deletedAt)))
      .orderBy(desc(salesInvoices.invoiceDate))
      .limit(1),
  ]);

  const delivery = latestDelivery[0];
  const invoice = latestInvoice[0];
  return {
    sourceQuotationNumber: quotation[0]?.quotationNumber ?? null,
    sourceQuotationDate: quotation[0]?.quotationDate ?? null,
    deliveryTypeName: deliveryType[0]?.name ?? null,
    paymentTermName: paymentTerm[0]?.name ?? null,
    dispatchDate: delivery?.deliveryDate ?? null,
    docketNumber: delivery?.docketNumber ?? delivery?.trackingNumber ?? null,
    ewayBillNumber: delivery?.ewayBillNumber ?? null,
    qcReportDate: delivery?.qcReportDate ?? null,
    qcVerifiedBy: delivery?.qcVerifiedBy ?? null,
    transporterName: delivery?.transporterName ?? null,
    vehicleNumber: delivery?.vehicleNumber ?? null,
    invoiceNumber: invoice?.invoiceNumber ?? null,
    invoiceDate: invoice?.invoiceDate ?? null,
    paidAmount: invoice?.paidAmount ?? null,
  };
}

/**
 * Every enquiry an order claims to fulfil must exist, belong to this tenant,
 * and belong to the order's own customer — consolidating one customer's
 * enquiries is the point, billing them to a different customer is a mistake.
 * Returns the de-duplicated ids in a stable order.
 */
async function assertOpportunitiesLinkable(tenantId: string, customerId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];

  const rows = await db
    .select({ id: opportunities.id, customerId: opportunities.customerId, opportunityNumber: opportunities.opportunityNumber })
    .from(opportunities)
    .where(and(eq(opportunities.tenantId, tenantId), inArray(opportunities.id, ids), isNull(opportunities.deletedAt)));

  const found = new Map(rows.map((row) => [row.id, row]));
  for (const id of ids) {
    const row = found.get(id);
    if (!row) throw new NotFoundError('Opportunity');
    // A deal raised before the account existed has no customer yet — linking it
    // to this order is how it gets one, so only a *mismatch* is an error.
    if (row.customerId && row.customerId !== customerId) {
      throw new ConflictError(`${row.opportunityNumber} belongs to a different customer and cannot be billed on this order`);
    }
  }
  return ids;
}

/** Writes the order↔enquiry links. Separate from the insert so the amend path can reuse it later. */
async function linkOpportunities(tx: DbLike, tenantId: string, saleOrderId: string, opportunityIds: string[], createdBy: string) {
  if (opportunityIds.length === 0) return;
  await tx
    .insert(saleOrderOpportunities)
    .values(opportunityIds.map((opportunityId) => ({ tenantId, saleOrderId, opportunityId, createdBy })))
    .onConflictDoNothing();
}

export async function createSaleOrder(tenantId: string, input: CreateSaleOrderInput, createdBy: string) {
  assertWarehouseInScope(input.warehouseId);
  await assertSalesReferencesValid(tenantId, input);
  await assertSalesLinesValid(tenantId, input.items);
  await assertLineRatesAllowed(tenantId, input.items, input.customerId);
  for (const item of input.items) {
    if (item.warehouseId) assertWarehouseInScope(item.warehouseId);
  }

  // Freight may be given as a percentage of the goods value instead of an
  // amount, so the goods subtotal has to be known before the real totals run.
  const goodsOnly = recalculateSalesTotals(input.items, input.orderDiscountPercent, 0, 0);
  const freight = resolveFreight(input, goodsOnly.taxableSubtotal);
  const totals = recalculateSalesTotals(input.items, input.orderDiscountPercent, freight, input.otherCharges, input.freightTaxPercent ?? 0);
  const customer = await db.query.customers.findFirst({ where: eq(customers.id, input.customerId), columns: { customerCode: true } });
  const division = input.divisionId
    ? await db.query.customerDivisions.findFirst({ where: eq(customerDivisions.id, input.divisionId), columns: { divisionCode: true } })
    : null;

  // One order may fulfil several enquiries; the single legacy column tracks the first.
  const sourceOpportunityIds = await assertOpportunitiesLinkable(
    tenantId,
    input.customerId,
    [...new Set([...(input.sourceOpportunityIds ?? []), ...(input.sourceOpportunityId ? [input.sourceOpportunityId] : [])])],
  );

  return db.transaction(async (tx) => {
    const orderNumber = await allocateDocumentNumber(tx, tenantId, 'SALE_ORDER', {
      customerCode: customer?.customerCode,
      divisionCode: division?.divisionCode,
    });

    const [order] = await tx
      .insert(saleOrders)
      .values({
        tenantId,
        orderNumber,
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate,
        customerId: input.customerId,
        divisionId: input.divisionId,
        contactId: input.contactId,
        sourceQuotationId: input.sourceQuotationId,
        sourceOpportunityId: sourceOpportunityIds[0],
        orderTypeId: input.orderTypeId,
        salesTeamId: input.salesTeamId,
        territoryId: input.territoryId,
        currencyId: input.currencyId,
        paymentTermId: input.paymentTermId,
        warehouseId: input.warehouseId,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        ...documentFieldValues(input),
        subtotal: totals.subtotal.toFixed(MONEY),
        orderDiscountPercent: input.orderDiscountPercent.toFixed(MONEY),
        orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        shippingCharge: totals.shippingCharge.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        freightTaxAmount: totals.freightTaxAmount.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
        status: 'DRAFT',
        allowBackorder: input.allowBackorder,
        remarks: input.remarks,
        createdBy,
      })
      .returning();
    if (!order) throw new Error('Failed to create sale order');

    await tx.insert(saleOrderItems).values(
      input.items.map((item, index) => ({
        tenantId,
        saleOrderId: order.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        warehouseId: item.warehouseId,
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

    await linkOpportunities(tx, tenantId, order.id, sourceOpportunityIds, createdBy);

    await logStatusChange(tx, tenantId, order.id, null, 'DRAFT', createdBy);
    return order;
  });
}

/**
 * Turns an accepted quotation into a draft Sale Order, carrying its terms
 * and lines across verbatim and recomputing every total from them
 * server-side — the two documents stay linked by an immutable id pair
 * (quotations.convertedToSaleOrderId / sale_orders.sourceQuotationId)
 * rather than dynamically, so a later edit to one never silently reshapes
 * the other.
 */
export async function convertQuotationToSaleOrder(
  tenantId: string,
  quotationId: string,
  input: ConvertSalesQuotationInput,
  userId: string,
) {
  assertWarehouseInScope(input.warehouseId);
  const quotation = await getSalesQuotationById(tenantId, quotationId);
  if (quotation.status === 'CONVERTED') throw new ConflictError('This quotation has already been converted to a sale order');
  if (quotation.items.length === 0) throw new ConflictError('This quotation has no lines to order');

  const orderItems = quotation.items.map((item) => ({
    productId: item.productId,
    description: item.description ?? undefined,
    quantity: Number(item.quantity),
    uomId: item.uomId ?? undefined,
    unitRate: Number(item.unitRate),
    discountPercent: Number(item.discountPercent),
    taxGroupId: item.taxGroupId ?? undefined,
    taxPercent: Number(item.taxPercent),
  }));
  // The quotation's own discount AMOUNT is carried across, not just its
  // percent: an order converted from a quotation has to total exactly what the
  // customer accepted, and re-deriving from a 2dp percent can shift it by a
  // rupee — which then disagrees with their purchase order.
  const totals = recalculateSalesTotals(
    orderItems,
    Number(quotation.orderDiscountPercent),
    Number(quotation.shippingCharge),
    Number(quotation.otherCharges),
    0,
    Number(quotation.orderDiscountAmount),
  );

  // Traceability per spec §8/§9: the order references the exact quotation
  // revision it was converted from (not just "the quotation"), and the
  // negotiation that produced that revision, when there was one. Since
  // `quotations`/`quotationItems` are always kept at the current/active
  // revision's state (see quotation-revision.service.ts), the line-copying
  // logic above already converts from the latest revision automatically —
  // this only adds the provenance stamps, nothing about what gets copied.
  const activeRevision = await getActiveRevision(tenantId, quotationId);
  const negotiation = activeRevision
    ? (
        await db
          .select({ id: quotationNegotiations.id })
          .from(quotationNegotiations)
          .where(and(eq(quotationNegotiations.resultingRevisionId, activeRevision.id), eq(quotationNegotiations.tenantId, tenantId)))
          .limit(1)
      )[0]
    : undefined;

  return db.transaction(async (tx) => {
    const orderNumber = await allocateDocumentNumber(tx, tenantId, 'SALE_ORDER', {});

    const [order] = await tx
      .insert(saleOrders)
      .values({
        tenantId,
        orderNumber,
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate,
        customerId: quotation.customerId,
        divisionId: quotation.divisionId,
        contactId: quotation.contactId,
        sourceQuotationId: quotation.id,
        sourceOpportunityId: quotation.opportunityId,
        sourceQuotationRevisionId: activeRevision?.id,
        sourceNegotiationId: negotiation?.id,
        salesTeamId: quotation.salesTeamId,
        territoryId: quotation.territoryId,
        currencyId: quotation.currencyId,
        paymentTermId: quotation.paymentTermId,
        warehouseId: input.warehouseId,
        subtotal: totals.subtotal.toFixed(MONEY),
        orderDiscountPercent: quotation.orderDiscountPercent,
        orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        shippingCharge: totals.shippingCharge.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
        status: 'DRAFT',
        allowBackorder: input.allowBackorder,
        remarks: quotation.remarks,
        createdBy: userId,
      })
      .returning();
    if (!order) throw new Error('Failed to create sale order from quotation');

    await tx.insert(saleOrderItems).values(
      orderItems.map((item, index) => ({
        tenantId,
        saleOrderId: order.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        quantity: item.quantity.toFixed(QTY),
        uomId: item.uomId,
        unitRate: item.unitRate.toFixed(MONEY),
        discountPercent: item.discountPercent.toFixed(MONEY),
        discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
        taxGroupId: item.taxGroupId,
        taxPercent: item.taxPercent.toFixed(MONEY),
        taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
        lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
      })),
    );

    await tx
      .update(quotations)
      .set({ status: 'CONVERTED', convertedToSaleOrderId: order.id, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(quotations.id, quotationId), eq(quotations.tenantId, tenantId)));

    await logStatusChange(tx, tenantId, order.id, null, 'DRAFT', userId, `Converted from quotation ${quotation.quotationNumber}`);
    return order;
  });
}

export async function updateSaleOrder(tenantId: string, id: string, input: UpdateSaleOrderInput, updatedBy: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (!(SALE_ORDER_EDITABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A sale order in status ${existing.status} can no longer be edited`);
  }
  await assertSalesReferencesValid(tenantId, { ...existing, ...input });
  if (input.items) {
    await assertSalesLinesValid(tenantId, input.items);
    // An edit may also change the customer, which changes their entitled price.
    await assertLineRatesAllowed(tenantId, input.items, input.customerId ?? existing.customerId);
  }
  if (input.warehouseId) assertWarehouseInScope(input.warehouseId);
  for (const item of input.items ?? []) {
    if (item.warehouseId) assertWarehouseInScope(item.warehouseId);
  }

  return db.transaction(async (tx) => {
    const items = input.items;
    const discountPercent = input.orderDiscountPercent ?? Number(existing.orderDiscountPercent);
    const freightTaxPercent = input.freightTaxPercent ?? Number(existing.freightTaxPercent ?? 0);
    const totals = items
      ? recalculateSalesTotals(
          items,
          discountPercent,
          resolveFreight(
            {
              freightPercent: input.freightPercent ?? (existing.freightPercent === null ? undefined : Number(existing.freightPercent)),
              shippingCharge: input.shippingCharge,
            },
            recalculateSalesTotals(items, discountPercent, 0, 0).taxableSubtotal,
          ) || Number(existing.shippingCharge),
          input.otherCharges ?? Number(existing.otherCharges),
          freightTaxPercent,
        )
      : null;

    if (items && totals) {
      await tx.delete(saleOrderItems).where(and(eq(saleOrderItems.saleOrderId, id), eq(saleOrderItems.tenantId, tenantId)));
      await tx.insert(saleOrderItems).values(
        items.map((item, index) => ({
          tenantId,
          saleOrderId: id,
          lineNumber: index + 1,
          productId: item.productId,
          description: item.description,
          warehouseId: item.warehouseId,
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
      .update(saleOrders)
      .set({
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate,
        customerId: input.customerId,
        divisionId: input.divisionId,
        contactId: input.contactId,
        orderTypeId: input.orderTypeId,
        salesTeamId: input.salesTeamId,
        territoryId: input.territoryId,
        currencyId: input.currencyId,
        paymentTermId: input.paymentTermId,
        warehouseId: input.warehouseId,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        allowBackorder: input.allowBackorder,
        remarks: input.remarks,
        ...documentFieldValues(input),
        ...(totals
          ? {
              subtotal: totals.subtotal.toFixed(MONEY),
              orderDiscountPercent: (input.orderDiscountPercent ?? Number(existing.orderDiscountPercent)).toFixed(MONEY),
              orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
              taxAmount: totals.taxAmount.toFixed(MONEY),
              shippingCharge: totals.shippingCharge.toFixed(MONEY),
              otherCharges: totals.otherCharges.toFixed(MONEY),
              freightTaxAmount: totals.freightTaxAmount.toFixed(MONEY),
              roundOff: totals.roundOff.toFixed(MONEY),
              grandTotal: totals.grandTotal.toFixed(MONEY),
              requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
            }
          : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

/**
 * Reserves stock for every line, inside the caller's transaction. A line
 * short of available stock is blocked unless the header allows backorders,
 * in which case it's flagged and simply skipped — never silently dropped,
 * never silently reserved past what's actually available.
 */
async function reserveOrderStock(
  tx: DbLike,
  tenantId: string,
  order: { id: string; warehouseId: string; allowBackorder: boolean },
  items: Array<{ id: string; productId: string; warehouseId: string | null; quantity: string }>,
  ) {
  const keys = items.map((item) => ({ productId: item.productId, warehouseId: item.warehouseId ?? order.warehouseId }));
  await lockBalancesInOrder(tx, tenantId, keys);

  for (const item of items) {
    const warehouseId = item.warehouseId ?? order.warehouseId;
    const warehouse = await tx.query.warehouses.findFirst({ where: eq(warehouses.id, warehouseId) });
    if (!warehouse) throw new NotFoundError('Warehouse');
    assertWarehouseTypeAllowsTransaction(warehouse.warehouseType, 'SALES_ISSUE');

    try {
      await reserveStock(tx, {
        tenantId,
        productId: item.productId,
        warehouseId,
        quantity: Number(item.quantity),
        referenceType: 'SALE_ORDER',
        referenceId: order.id,
      });
      await tx.update(saleOrderItems).set({ reservedQuantity: item.quantity, isBackordered: false, updatedAt: new Date() }).where(eq(saleOrderItems.id, item.id));
    } catch (error) {
      if (!(error instanceof NegativeStockError)) throw error;
      if (!order.allowBackorder) throw error;
      await tx.update(saleOrderItems).set({ reservedQuantity: '0', isBackordered: true, updatedAt: new Date() }).where(eq(saleOrderItems.id, item.id));
    }
  }
}

/**
 * Re-reads the order inside the transaction, holding a row lock, and confirms
 * it is still in one of the expected states.
 *
 * The caller's own status check runs on a pooled connection before the
 * transaction opens, so two requests arriving together both read the *old*
 * status and both proceed — which double-reserved stock on a double-submit
 * (the stock balance is incremented, so the second reservation permanently
 * held quantity no order was backing). Locking the order row here serialises
 * the two, and the loser sees the state the winner left behind.
 */
async function lockOrderForTransition(
  tx: DbLike,
  tenantId: string,
  id: string,
  allowed: readonly string[],
  action: string,
) {
  const [locked] = await tx
    .select()
    .from(saleOrders)
    .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt)))
    .for('update');
  if (!locked) throw new NotFoundError('Sale order');
  if (!allowed.includes(locked.status)) {
    throw new ConflictError(`${action} (current status: ${locked.status})`);
  }
  return locked;
}

/** Draft → (Pending Approval, if the value requires it) → Confirmed, reserving stock the moment it becomes Confirmed. */
export async function submitSaleOrder(tenantId: string, id: string, userId: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a draft sale order can be submitted (current status: ${existing.status})`);
  }

  return db.transaction(async (tx) => {
    await lockOrderForTransition(tx, tenantId, id, ['DRAFT'], 'Only a draft sale order can be submitted');

    if (existing.requiredApprovalLevels === 0) {
      await reserveOrderStock(tx, tenantId, existing, existing.items);
      const [updated] = await tx
        .update(saleOrders)
        .set({ status: 'CONFIRMED', confirmedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
        .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
        .returning();
      await logStatusChange(tx, tenantId, id, existing.status, 'CONFIRMED', userId);
      return { before: existing, after: updated! };
    }

    const [updated] = await tx
      .update(saleOrders)
      .set({ status: 'PENDING_APPROVAL', updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();
    await logStatusChange(tx, tenantId, id, existing.status, 'PENDING_APPROVAL', userId);
    return { before: existing, after: updated! };
  });
}

/** Records one approver's decision. A rejection returns the order to Draft; the final approval reserves stock and confirms it — never a single approver for a high-value order. */
export async function decideSaleOrder(tenantId: string, id: string, input: ApproveSaleOrderInput, approverId: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (existing.status !== 'PENDING_APPROVAL') {
    throw new ConflictError(`Only a sale order pending approval can be decided (current status: ${existing.status})`);
  }

  return db.transaction(async (tx) => {
    // Two approvers clicking at once would otherwise both record a decision
    // and both reserve stock — see lockOrderForTransition.
    const locked = await lockOrderForTransition(
      tx,
      tenantId,
      id,
      ['PENDING_APPROVAL'],
      'Only a sale order pending approval can be decided',
    );

    const level = locked.currentApprovalLevel + 1;
    await tx.insert(saleOrderApprovals).values({ tenantId, saleOrderId: id, approvalLevel: level, approverId, decision: input.decision, comments: input.comments });

    const rejected = input.decision === 'REJECTED';
    const fullyApproved = !rejected && level >= locked.requiredApprovalLevels;

    if (fullyApproved) {
      await reserveOrderStock(tx, tenantId, existing, existing.items);
    }

    const [updated] = await tx
      .update(saleOrders)
      .set({
        currentApprovalLevel: rejected ? 0 : level,
        status: rejected ? 'DRAFT' : fullyApproved ? 'CONFIRMED' : 'PENDING_APPROVAL',
        approvedAt: fullyApproved ? new Date() : null,
        confirmedAt: fullyApproved ? new Date() : null,
        updatedBy: approverId,
        updatedAt: new Date(),
      })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();

    await logStatusChange(tx, tenantId, id, existing.status, updated!.status, approverId, input.comments);
    return { before: existing, after: updated! };
  });
}

// Shipping is handled by delivery.service.ts's createAndPostDelivery, which
// persists a real Delivery document (number, transport capture, immutable
// line history) instead of mutating this order's rows with no record of the
// shipment event — see that file for what replaced the old dispatch action.

export async function cancelSaleOrder(tenantId: string, id: string, reason: string, userId: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (existing.status === 'CANCELLED') throw new ConflictError('This sale order is already cancelled');
  if (existing.status === 'FULFILLED') throw new ConflictError('A fully fulfilled sale order cannot be cancelled');

  return db.transaction(async (tx) => {
    // Without the lock two cancellations both release the same held stock.
    await lockOrderForTransition(
      tx,
      tenantId,
      id,
      ['DRAFT', 'PENDING_APPROVAL', 'CONFIRMED', 'PARTIALLY_FULFILLED'],
      'This sale order can no longer be cancelled',
    );

    for (const item of existing.items) {
      const reserved = Number(item.reservedQuantity);
      if (reserved <= 0) continue;
      const warehouseId = item.warehouseId ?? existing.warehouseId;
      await releaseReservedStock(tx, { tenantId, productId: item.productId, warehouseId, quantity: reserved, referenceType: 'SALE_ORDER', referenceId: existing.id });
      await tx.update(saleOrderItems).set({ reservedQuantity: '0', updatedAt: new Date() }).where(eq(saleOrderItems.id, item.id));
    }

    const [updated] = await tx
      .update(saleOrders)
      .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();

    await logStatusChange(tx, tenantId, id, existing.status, 'CANCELLED', userId, reason);
    return { before: existing, after: updated! };
  });
}

export async function deleteSaleOrder(tenantId: string, id: string, deletedBy: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (existing.status !== 'DRAFT') throw new ConflictError('Only a draft sale order can be deleted; cancel it instead');

  await db
    .update(saleOrders)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)));

  return existing;
}

/** Non-throwing check used by the route layer to decide whether "Export" is offered at all. */
export function canExportSaleOrders(): boolean {
  return hasPermission(PERMISSIONS.SO_EXPORT);
}

/** Guards a rate edited away from the product's standard selling price — there is no Price List module yet, so that price is the only baseline to compare against. */
async function assertLineRatesAllowed(
  tenantId: string,
  items: Array<{ productId: string; unitRate: number; quantity?: number }>,
  customerId?: string,
): Promise<void> {
  // The baseline is the price the pricing chain resolves for THIS customer at
  // THIS quantity — a customer on a negotiated price or a distributor list is
  // quoting their correct rate, not overriding anything, so comparing against
  // the standard price alone would have demanded the override right for an
  // entirely ordinary sale.
  const resolved = await resolvePrices(
    tenantId,
    customerId,
    items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
  );

  const overridden = items.some((item, index) => {
    const entitled = resolved[index];
    if (!entitled || entitled.source === 'NONE') return false;
    return entitled.unitPrice !== item.unitRate;
  });
  if (overridden && !hasPermission(PERMISSIONS.SO_OVERRIDE_RATE)) {
    throw new ForbiddenError(PERMISSIONS.SO_OVERRIDE_RATE);
  }
}
