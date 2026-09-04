import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type { BatchListQuery, SerialListQuery, UpdateSerialStatusInput } from '@pon/shared';
import { batches, db, products, serialNumbers, suppliers, warehouses, goodsReceiptNotes } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import type { DbLike } from './number-series.service';

const QTY = 4;

export interface TrackedLineInput {
  productId: string;
  acceptedQuantity: number;
  batchNumber?: string;
  serialNumbers?: string[];
  manufacturingDate?: string;
  expiryDate?: string;
  unitRate: number;
}

export interface TrackingFlags {
  productId: string;
  productName: string;
  batchEnabled: boolean;
  serialEnabled: boolean;
  expiryEnabled: boolean;
}

/** Loads the tracking flags for a set of products in one query. */
export async function getTrackingFlags(tenantId: string, productIds: string[]): Promise<Map<string, TrackingFlags>> {
  if (productIds.length === 0) return new Map();
  const rows = await db
    .select({
      productId: products.id,
      productName: products.productName,
      batchEnabled: products.batchEnabled,
      serialEnabled: products.serialEnabled,
      expiryEnabled: products.expiryEnabled,
    })
    .from(products)
    .where(and(eq(products.tenantId, tenantId), inArray(products.id, productIds)));

  return new Map(rows.map((r) => [r.productId, r]));
}

/**
 * Enforces what a product's tracking flags actually require on receipt.
 *
 * These rules cannot live in the Zod schema because they depend on the
 * product row, not the submitted payload — a batch number is mandatory or
 * meaningless depending entirely on how the product is configured.
 */
export async function assertTrackingRequirements(tenantId: string, lines: TrackedLineInput[]): Promise<void> {
  const flags = await getTrackingFlags(tenantId, [...new Set(lines.map((l) => l.productId))]);

  for (const line of lines) {
    const flag = flags.get(line.productId);
    if (!flag) continue;
    const name = flag.productName;

    if (flag.batchEnabled && !line.batchNumber?.trim()) {
      throw new ConflictError(`${name} is batch tracked — a batch number is required on every received line`);
    }

    if (flag.expiryEnabled && !line.expiryDate) {
      throw new ConflictError(`${name} is expiry tracked — an expiry date is required on every received line`);
    }

    if (flag.serialEnabled) {
      const serials = (line.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean);
      if (serials.length !== line.acceptedQuantity) {
        throw new ConflictError(
          `${name} is serial tracked — supply exactly one serial number per accepted unit (${serials.length} given for ${line.acceptedQuantity} accepted)`,
        );
      }
      // Duplicates within the same submission would silently collapse on insert.
      if (new Set(serials).size !== serials.length) {
        throw new ConflictError(`${name} has duplicate serial numbers in the same receipt`);
      }
    }
  }

  // A serial already on file cannot be received again — that is the same
  // physical unit arriving twice, and the unique index would reject it anyway.
  const allSerials = lines.flatMap((l) => (l.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean));
  if (allSerials.length > 0) {
    const existing = await db
      .select({ serialNumber: serialNumbers.serialNumber })
      .from(serialNumbers)
      .where(and(eq(serialNumbers.tenantId, tenantId), inArray(serialNumbers.serialNumber, allSerials)));

    if (existing.length > 0) {
      const sample = existing.slice(0, 5).map((e) => e.serialNumber).join(', ');
      throw new ConflictError(
        `Serial number(s) already recorded: ${sample}${existing.length > 5 ? ` and ${existing.length - 5} more` : ''}`,
      );
    }
  }
}

/**
 * Records batches and serial units for a posted receipt.
 *
 * Runs inside the GRN's own transaction, so tracking either lands with the
 * stock movement or rolls back with it — a batch with no stock behind it
 * would be worse than no batch at all.
 */
export async function recordTrackingForReceipt(
  tx: DbLike,
  tenantId: string,
  context: { grnId: string; supplierId: string; warehouseId: string; receiptDate: string; userId: string },
  lines: TrackedLineInput[],
  flags: Map<string, TrackingFlags>,
): Promise<void> {
  for (const line of lines) {
    const flag = flags.get(line.productId);
    if (!flag || line.acceptedQuantity <= 0) continue;

    let batchId: string | null = null;

    if (flag.batchEnabled && line.batchNumber?.trim()) {
      const batchNumber = line.batchNumber.trim();

      // Receiving the same lot again tops up the existing row rather than
      // creating a second batch with the same number.
      const [existing] = await tx
        .select({ id: batches.id })
        .from(batches)
        .where(
          and(
            eq(batches.tenantId, tenantId),
            eq(batches.productId, line.productId),
            eq(batches.batchNumber, batchNumber),
          ),
        )
        .limit(1);

      if (existing) {
        await tx
          .update(batches)
          .set({
            receivedQuantity: sql`${batches.receivedQuantity} + ${line.acceptedQuantity.toFixed(QTY)}`,
            availableQuantity: sql`${batches.availableQuantity} + ${line.acceptedQuantity.toFixed(QTY)}`,
            updatedAt: new Date(),
          })
          .where(eq(batches.id, existing.id));
        batchId = existing.id;
      } else {
        const [created] = await tx
          .insert(batches)
          .values({
            tenantId,
            batchNumber,
            productId: line.productId,
            manufacturingDate: line.manufacturingDate,
            expiryDate: line.expiryDate,
            supplierId: context.supplierId,
            grnId: context.grnId,
            warehouseId: context.warehouseId,
            receivedQuantity: line.acceptedQuantity.toFixed(QTY),
            availableQuantity: line.acceptedQuantity.toFixed(QTY),
            unitCost: line.unitRate.toFixed(QTY),
            createdBy: context.userId,
          })
          .returning({ id: batches.id });
        batchId = created?.id ?? null;
      }
    }

    if (flag.serialEnabled) {
      const serials = (line.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean);
      if (serials.length > 0) {
        await tx.insert(serialNumbers).values(
          serials.map((serialNumber) => ({
            tenantId,
            serialNumber,
            productId: line.productId,
            batchId,
            supplierId: context.supplierId,
            grnId: context.grnId,
            warehouseId: context.warehouseId,
            status: 'AVAILABLE' as const,
            purchaseDate: context.receiptDate,
            unitCost: line.unitRate.toFixed(QTY),
            createdBy: context.userId,
          })),
        );
      }
    }
  }
}

/** Reduces a batch's remaining quantity as it is consumed (returns, issues, adjustments). */
export async function consumeBatch(
  tx: DbLike,
  tenantId: string,
  productId: string,
  batchNumber: string,
  quantity: number,
): Promise<void> {
  await tx
    .update(batches)
    .set({
      availableQuantity: sql`greatest(${batches.availableQuantity} - ${quantity.toFixed(QTY)}, 0)`,
      updatedAt: new Date(),
    })
    .where(
      and(eq(batches.tenantId, tenantId), eq(batches.productId, productId), eq(batches.batchNumber, batchNumber)),
    );
}

/* ------------------------------- queries ------------------------------- */

export async function listBatches(tenantId: string, query: BatchListQuery) {
  const conditions = [eq(batches.tenantId, tenantId)];
  if (query.search) conditions.push(ilike(batches.batchNumber, `%${query.search}%`));
  if (query.productId) conditions.push(eq(batches.productId, query.productId));
  if (query.warehouseId) conditions.push(eq(batches.warehouseId, query.warehouseId));
  if (query.availableOnly) conditions.push(sql`${batches.availableQuantity} > 0`);
  if (query.expiredOnly) {
    conditions.push(sql`${batches.expiryDate} is not null and ${batches.expiryDate} < current_date`);
  } else if (query.expiringInDays !== undefined) {
    conditions.push(
      sql`${batches.expiryDate} is not null and ${batches.expiryDate} >= current_date and ${batches.expiryDate} <= current_date + (${query.expiringInDays} || ' days')::interval`,
    );
  }
  const where = and(...conditions);

  const sortColumn = {
    batchNumber: batches.batchNumber,
    expiryDate: batches.expiryDate,
    availableQuantity: batches.availableQuantity,
    createdAt: batches.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: batches.id,
        batchNumber: batches.batchNumber,
        productId: batches.productId,
        productName: products.productName,
        sku: products.sku,
        supplierName: suppliers.supplierName,
        grnNumber: goodsReceiptNotes.grnNumber,
        warehouseName: warehouses.name,
        manufacturingDate: batches.manufacturingDate,
        expiryDate: batches.expiryDate,
        receivedQuantity: batches.receivedQuantity,
        availableQuantity: batches.availableQuantity,
        unitCost: batches.unitCost,
        // Negative means already expired; null when the batch has no expiry.
        daysToExpiry: sql<string | null>`case when ${batches.expiryDate} is null then null else ${batches.expiryDate} - current_date end`,
      })
      .from(batches)
      .innerJoin(products, eq(products.id, batches.productId))
      .leftJoin(suppliers, eq(suppliers.id, batches.supplierId))
      .leftJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, batches.grnId))
      .leftJoin(warehouses, eq(warehouses.id, batches.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(batches).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function listSerials(tenantId: string, query: SerialListQuery) {
  const conditions = [eq(serialNumbers.tenantId, tenantId)];
  if (query.search) conditions.push(ilike(serialNumbers.serialNumber, `%${query.search}%`));
  if (query.productId) conditions.push(eq(serialNumbers.productId, query.productId));
  if (query.warehouseId) conditions.push(eq(serialNumbers.warehouseId, query.warehouseId));
  if (query.batchId) conditions.push(eq(serialNumbers.batchId, query.batchId));
  if (query.status) conditions.push(eq(serialNumbers.status, query.status));
  const where = and(...conditions);

  const sortColumn = {
    serialNumber: serialNumbers.serialNumber,
    status: serialNumbers.status,
    createdAt: serialNumbers.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: serialNumbers.id,
        serialNumber: serialNumbers.serialNumber,
        productId: serialNumbers.productId,
        productName: products.productName,
        sku: products.sku,
        batchNumber: batches.batchNumber,
        supplierName: suppliers.supplierName,
        grnNumber: goodsReceiptNotes.grnNumber,
        warehouseName: warehouses.name,
        status: serialNumbers.status,
        purchaseDate: serialNumbers.purchaseDate,
        unitCost: serialNumbers.unitCost,
        remarks: serialNumbers.remarks,
      })
      .from(serialNumbers)
      .innerJoin(products, eq(products.id, serialNumbers.productId))
      .leftJoin(batches, eq(batches.id, serialNumbers.batchId))
      .leftJoin(suppliers, eq(suppliers.id, serialNumbers.supplierId))
      .leftJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, serialNumbers.grnId))
      .leftJoin(warehouses, eq(warehouses.id, serialNumbers.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(serialNumbers).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function updateSerialStatus(
  tenantId: string,
  id: string,
  input: UpdateSerialStatusInput,
  userId: string,
) {
  const [existing] = await db
    .select()
    .from(serialNumbers)
    .where(and(eq(serialNumbers.id, id), eq(serialNumbers.tenantId, tenantId)))
    .limit(1);
  if (!existing) throw new NotFoundError('Serial number');

  const [updated] = await db
    .update(serialNumbers)
    .set({
      status: input.status,
      remarks: input.remarks,
      // A unit that has left the business no longer sits in a warehouse.
      warehouseId: input.status === 'ISSUED' || input.status === 'SCRAPPED' ? null : existing.warehouseId,
      updatedAt: new Date(),
    })
    .where(and(eq(serialNumbers.id, id), eq(serialNumbers.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}
