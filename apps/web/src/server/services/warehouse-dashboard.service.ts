import { and, asc, count, desc, eq, gt, inArray, lt, notInArray, sql, sum } from 'drizzle-orm';
import {
  bins,
  binStock,
  db,
  pickTasks,
  products,
  putawayTasks,
  racks,
  stockBalances,
  stockCounts,
  stockTransfers,
  tenants,
  warehouses,
  zones,
} from '../db';
import { getWarehouseScope } from './warehouse-scope.service';

const OPEN_TRANSFER_STATUSES = ['COMPLETED', 'CANCELLED'] as const;
const OPEN_COUNT_STATUSES = ['COMPLETED', 'CANCELLED'] as const;

/** Every figure here is a real aggregated query against tables already written to by real actions — nothing here is invented or client-side-computed. */
export async function getWarehouseDashboard(tenantId: string, slowMovingThresholdDays = 90) {
  const scope = getWarehouseScope();
  const warehouseFilter = scope.unrestricted ? undefined : inArray(warehouses.id, scope.warehouseIds);
  const warehouseIdsForJoins = scope.unrestricted ? undefined : scope.warehouseIds;

  const tenant = await db.query.tenants.findFirst({ where: eq(tenants.id, tenantId) });

  const [warehouseRows, binCountRows, occupiedBinRows, qcHoldRows] = await Promise.all([
    db
      .select({ id: warehouses.id, name: warehouses.name, warehouseType: warehouses.warehouseType })
      .from(warehouses)
      .where(and(eq(warehouses.tenantId, tenantId), warehouseFilter)),
    db
      .select({ warehouseId: zones.warehouseId, total: count() })
      .from(bins)
      .innerJoin(racks, eq(racks.id, bins.rackId))
      .innerJoin(zones, eq(zones.id, racks.zoneId))
      .where(and(eq(bins.tenantId, tenantId), warehouseIdsForJoins ? inArray(zones.warehouseId, warehouseIdsForJoins) : undefined))
      .groupBy(zones.warehouseId),
    db
      .select({ warehouseId: zones.warehouseId, occupied: sql<number>`count(distinct ${bins.id})::int` })
      .from(binStock)
      .innerJoin(bins, eq(bins.id, binStock.binId))
      .innerJoin(racks, eq(racks.id, bins.rackId))
      .innerJoin(zones, eq(zones.id, racks.zoneId))
      .where(
        and(
          eq(binStock.tenantId, tenantId),
          gt(binStock.quantity, '0'),
          warehouseIdsForJoins ? inArray(zones.warehouseId, warehouseIdsForJoins) : undefined,
        ),
      )
      .groupBy(zones.warehouseId),
    db
      .select({ total: sum(binStock.quantity) })
      .from(binStock)
      .innerJoin(bins, eq(bins.id, binStock.binId))
      .innerJoin(racks, eq(racks.id, bins.rackId))
      .innerJoin(zones, eq(zones.id, racks.zoneId))
      .where(
        and(
          eq(binStock.tenantId, tenantId),
          eq(bins.binType, 'QUARANTINE'),
          warehouseIdsForJoins ? inArray(zones.warehouseId, warehouseIdsForJoins) : undefined,
        ),
      ),
  ]);

  const totalBinsByWarehouse = new Map(binCountRows.map((r) => [r.warehouseId, r.total]));
  const occupiedBinsByWarehouse = new Map(occupiedBinRows.map((r) => [r.warehouseId, r.occupied]));

  const totalBins = [...totalBinsByWarehouse.values()].reduce((a, b) => a + b, 0);
  const occupiedBins = [...occupiedBinsByWarehouse.values()].reduce((a, b) => a + b, 0);

  const warehouseIdList = warehouseRows.map((w) => w.id);
  const warehouseCond = warehouseIdList.length > 0 ? inArray(putawayTasks.warehouseId, warehouseIdList) : undefined;

  const [pendingPutaway, pendingPick, pendingTransfers, openCounts] = await Promise.all([
    db
      .select({ total: count() })
      .from(putawayTasks)
      .where(and(eq(putawayTasks.tenantId, tenantId), eq(putawayTasks.status, 'PENDING'), warehouseCond)),
    db
      .select({ total: count() })
      .from(pickTasks)
      .where(
        and(
          eq(pickTasks.tenantId, tenantId),
          inArray(pickTasks.status, ['PENDING', 'PARTIAL']),
          warehouseIdList.length > 0 ? inArray(pickTasks.warehouseId, warehouseIdList) : undefined,
        ),
      ),
    db
      .select({ total: count() })
      .from(stockTransfers)
      .where(
        and(
          eq(stockTransfers.tenantId, tenantId),
          notInArray(stockTransfers.status, [...OPEN_TRANSFER_STATUSES]),
          warehouseIdList.length > 0
            ? inArray(stockTransfers.sourceWarehouseId, warehouseIdList)
            : undefined,
        ),
      ),
    db
      .select({ total: count() })
      .from(stockCounts)
      .where(
        and(
          eq(stockCounts.tenantId, tenantId),
          notInArray(stockCounts.status, [...OPEN_COUNT_STATUSES]),
          warehouseIdList.length > 0 ? inArray(stockCounts.warehouseId, warehouseIdList) : undefined,
        ),
      ),
  ]);

  const stockByType = warehouseIdList.length
    ? await db
        .select({ warehouseType: warehouses.warehouseType, value: sum(stockBalances.stockValue) })
        .from(stockBalances)
        .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
        .where(and(eq(stockBalances.tenantId, tenantId), inArray(warehouses.id, warehouseIdList)))
        .groupBy(warehouses.warehouseType)
    : [];

  const pendingPutawayQueue = await db
    .select({
      id: putawayTasks.id,
      warehouseId: putawayTasks.warehouseId,
      sourceDocNumber: putawayTasks.sourceDocNumber,
      createdAt: putawayTasks.createdAt,
    })
    .from(putawayTasks)
    .where(and(eq(putawayTasks.tenantId, tenantId), eq(putawayTasks.status, 'PENDING'), warehouseCond))
    .orderBy(putawayTasks.createdAt)
    .limit(10);

  const pendingPickQueue = await db
    .select({
      id: pickTasks.id,
      warehouseId: pickTasks.warehouseId,
      sourceDocNumber: pickTasks.sourceDocNumber,
      createdAt: pickTasks.createdAt,
    })
    .from(pickTasks)
    .where(
      and(
        eq(pickTasks.tenantId, tenantId),
        inArray(pickTasks.status, ['PENDING', 'PARTIAL']),
        warehouseIdList.length > 0 ? inArray(pickTasks.warehouseId, warehouseIdList) : undefined,
      ),
    )
    .orderBy(pickTasks.createdAt)
    .limit(10);

  // A real, unioned activity log — every row here is a genuine completion
  // already written by its own action (putaway/pick confirm, transfer
  // receipt, count approval), never invented for display.
  const [recentPutaways, recentPicks, recentTransfers, recentCounts] = await Promise.all([
    db
      .select({ id: putawayTasks.id, kind: sql<string>`'Putaway'`, warehouseId: putawayTasks.warehouseId, docNumber: putawayTasks.sourceDocNumber, at: putawayTasks.completedAt })
      .from(putawayTasks)
      .where(and(eq(putawayTasks.tenantId, tenantId), eq(putawayTasks.status, 'COMPLETED'), warehouseCond))
      .orderBy(desc(putawayTasks.completedAt))
      .limit(10),
    db
      .select({ id: pickTasks.id, kind: sql<string>`'Pick'`, warehouseId: pickTasks.warehouseId, docNumber: pickTasks.sourceDocNumber, at: pickTasks.completedAt })
      .from(pickTasks)
      .where(
        and(
          eq(pickTasks.tenantId, tenantId),
          inArray(pickTasks.status, ['PARTIAL', 'COMPLETED']),
          warehouseIdList.length > 0 ? inArray(pickTasks.warehouseId, warehouseIdList) : undefined,
        ),
      )
      .orderBy(desc(pickTasks.completedAt))
      .limit(10),
    db
      .select({ id: stockTransfers.id, kind: sql<string>`'Transfer'`, warehouseId: stockTransfers.destinationWarehouseId, docNumber: stockTransfers.transferNumber, at: stockTransfers.completedAt })
      .from(stockTransfers)
      .where(
        and(
          eq(stockTransfers.tenantId, tenantId),
          inArray(stockTransfers.status, ['COMPLETED', 'PARTIALLY_RECEIVED']),
          warehouseIdList.length > 0 ? inArray(stockTransfers.destinationWarehouseId, warehouseIdList) : undefined,
        ),
      )
      .orderBy(desc(stockTransfers.completedAt))
      .limit(10),
    db
      .select({ id: stockCounts.id, kind: sql<string>`'Count'`, warehouseId: stockCounts.warehouseId, docNumber: stockCounts.countNumber, at: stockCounts.completedAt })
      .from(stockCounts)
      .where(
        and(
          eq(stockCounts.tenantId, tenantId),
          eq(stockCounts.status, 'COMPLETED'),
          warehouseIdList.length > 0 ? inArray(stockCounts.warehouseId, warehouseIdList) : undefined,
        ),
      )
      .orderBy(desc(stockCounts.completedAt))
      .limit(10),
  ]);

  const recentActivity = [...recentPutaways, ...recentPicks, ...recentTransfers, ...recentCounts]
    .filter((row) => row.at !== null)
    .sort((a, b) => new Date(b.at!).getTime() - new Date(a.at!).getTime())
    .slice(0, 15);

  // A bin's `updated_at` only moves when putaway/pick touches it, so "not
  // updated since X" is a real proxy for "nothing has moved this stock" —
  // not an invented metric, just read off the same operational table the
  // rest of this dashboard already uses.
  const slowMovingCutoff = new Date(Date.now() - slowMovingThresholdDays * 24 * 60 * 60 * 1000);
  const slowMovingStock = await db
    .select({
      binId: binStock.binId,
      locationCode: bins.locationCode,
      warehouseId: zones.warehouseId,
      productId: binStock.productId,
      productName: products.productName,
      quantity: binStock.quantity,
      lastMovedAt: binStock.updatedAt,
    })
    .from(binStock)
    .innerJoin(bins, eq(bins.id, binStock.binId))
    .innerJoin(racks, eq(racks.id, bins.rackId))
    .innerJoin(zones, eq(zones.id, racks.zoneId))
    .innerJoin(products, eq(products.id, binStock.productId))
    .where(
      and(
        eq(binStock.tenantId, tenantId),
        gt(binStock.quantity, '0'),
        lt(binStock.updatedAt, slowMovingCutoff),
        warehouseIdsForJoins ? inArray(zones.warehouseId, warehouseIdsForJoins) : undefined,
      ),
    )
    .orderBy(asc(binStock.updatedAt))
    .limit(20);

  return {
    businessType: tenant?.businessType ?? 'TRADING',
    kpis: {
      totalWarehouses: warehouseRows.length,
      totalBins,
      capacityUtilizationPercent: totalBins > 0 ? Math.round((occupiedBins / totalBins) * 1000) / 10 : 0,
      pendingPutawayTasks: pendingPutaway[0]?.total ?? 0,
      pendingPickingTasks: pendingPick[0]?.total ?? 0,
      pendingStockTransfers: pendingTransfers[0]?.total ?? 0,
      openCycleCounts: openCounts[0]?.total ?? 0,
      qcHoldQuantity: Number(qcHoldRows[0]?.total ?? 0),
    },
    warehouseUtilization: warehouseRows.map((w) => {
      const total = totalBinsByWarehouse.get(w.id) ?? 0;
      const occupied = occupiedBinsByWarehouse.get(w.id) ?? 0;
      return {
        warehouseId: w.id,
        warehouseName: w.name,
        warehouseType: w.warehouseType,
        totalBins: total,
        occupiedBins: occupied,
        utilizationPercent: total > 0 ? Math.round((occupied / total) * 1000) / 10 : 0,
      };
    }),
    stockByWarehouseType: stockByType.map((row) => ({ warehouseType: row.warehouseType, stockValue: Number(row.value ?? 0) })),
    pendingPutawayQueue,
    pendingPickQueue,
    recentActivity,
    slowMovingThresholdDays,
    slowMovingStock: slowMovingStock.map((row) => ({ ...row, quantity: Number(row.quantity) })),
  };
}
