import { and, asc, count, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type {
  BinListQuery,
  CreateBinInput,
  CreateRackInput,
  CreateShelfInput,
  CreateZoneInput,
  GenerateBinsInput,
  RackListQuery,
  ShelfListQuery,
  UpdateBinInput,
  UpdateRackInput,
  UpdateShelfInput,
  UpdateZoneInput,
  ZoneListQuery,
} from '@pon/shared';
import { bins, db, racks, shelves, warehouses, zones } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

/**
 * Turns a unique-index violation into a readable 409.
 *
 * Drizzle wraps driver errors in a DrizzleQueryError, so the Postgres SQLSTATE
 * lives on `.cause` rather than the thrown error itself — reading `.code`
 * directly finds nothing and the conflict escapes as a 500.
 */
function asConflict(error: unknown, message: string): never {
  for (let current: unknown = error, depth = 0; current && depth < 5; depth += 1) {
    if ((current as { code?: string }).code === '23505') throw new ConflictError(message);
    current = (current as { cause?: unknown }).cause;
  }
  throw error;
}

/* ------------------------------------------------------------------ */
/* Zones                                                               */
/* ------------------------------------------------------------------ */

export async function listZones(tenantId: string, query: ZoneListQuery) {
  const conditions = [eq(zones.tenantId, tenantId), isNull(zones.deletedAt)];
  if (query.search) conditions.push(ilike(zones.name, `%${query.search}%`));
  if (query.warehouseId) conditions.push(eq(zones.warehouseId, query.warehouseId));
  if (query.isActive !== undefined) conditions.push(eq(zones.isActive, query.isActive));
  const where = and(...conditions);

  const sortColumn = { code: zones.code, name: zones.name, createdAt: zones.createdAt }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: zones.id,
        warehouseId: zones.warehouseId,
        warehouseName: warehouses.name,
        code: zones.code,
        name: zones.name,
        description: zones.description,
        isActive: zones.isActive,
        createdAt: zones.createdAt,
        rackCount: sql<number>`(
          select count(*)::int from ${racks}
          where ${racks.zoneId} = ${zones.id} and ${racks.deletedAt} is null
        )`,
      })
      .from(zones)
      .innerJoin(warehouses, eq(warehouses.id, zones.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(zones).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getZoneById(tenantId: string, id: string) {
  const zone = await db.query.zones.findFirst({
    where: and(eq(zones.id, id), eq(zones.tenantId, tenantId), isNull(zones.deletedAt)),
  });
  if (!zone) throw new NotFoundError('Zone');
  return zone;
}

export async function createZone(tenantId: string, input: CreateZoneInput, createdBy: string) {
  // The warehouse must belong to this tenant — the id arrives from the client.
  const warehouse = await db.query.warehouses.findFirst({
    where: and(eq(warehouses.id, input.warehouseId), eq(warehouses.tenantId, tenantId), isNull(warehouses.deletedAt)),
  });
  if (!warehouse) throw new NotFoundError('Warehouse');

  try {
    const [zone] = await db.insert(zones).values({ ...input, tenantId, createdBy }).returning();
    return zone!;
  } catch (error) {
    asConflict(error, `Zone code ${input.code} already exists in ${warehouse.name}`);
  }
}

export async function updateZone(tenantId: string, id: string, input: UpdateZoneInput, updatedBy: string) {
  const existing = await getZoneById(tenantId, id);
  try {
    const [updated] = await db
      .update(zones)
      .set({ ...input, updatedBy, updatedAt: new Date() })
      .where(and(eq(zones.id, id), eq(zones.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    asConflict(error, `Zone code ${input.code} already exists in this warehouse`);
  }
}

export async function deleteZone(tenantId: string, id: string, deletedBy: string) {
  const existing = await getZoneById(tenantId, id);

  // Soft-deleting the parent would leave its racks addressable but orphaned.
  const rackCount = (
    await db
      .select({ total: count() })
      .from(racks)
      .where(and(eq(racks.zoneId, id), eq(racks.tenantId, tenantId), isNull(racks.deletedAt)))
  )[0]?.total ?? 0;

  if (rackCount > 0) {
    throw new ConflictError(`Zone ${existing.code} still holds ${rackCount} rack(s). Remove them first.`);
  }

  await db
    .update(zones)
    .set({ deletedAt: new Date(), updatedBy: deletedBy })
    .where(and(eq(zones.id, id), eq(zones.tenantId, tenantId)));

  return existing;
}

/* ------------------------------------------------------------------ */
/* Racks                                                               */
/* ------------------------------------------------------------------ */

export async function listRacks(tenantId: string, query: RackListQuery) {
  const conditions = [eq(racks.tenantId, tenantId), isNull(racks.deletedAt)];
  if (query.search) conditions.push(ilike(racks.name, `%${query.search}%`));
  if (query.zoneId) conditions.push(eq(racks.zoneId, query.zoneId));
  if (query.warehouseId) conditions.push(eq(zones.warehouseId, query.warehouseId));
  if (query.isActive !== undefined) conditions.push(eq(racks.isActive, query.isActive));
  const where = and(...conditions);

  const sortColumn = { code: racks.code, name: racks.name, createdAt: racks.createdAt }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: racks.id,
        zoneId: racks.zoneId,
        zoneCode: zones.code,
        zoneName: zones.name,
        warehouseId: zones.warehouseId,
        warehouseName: warehouses.name,
        code: racks.code,
        name: racks.name,
        rows: racks.rows,
        columns: racks.columns,
        isActive: racks.isActive,
        createdAt: racks.createdAt,
        binCount: sql<number>`(
          select count(*)::int from ${bins}
          where ${bins.rackId} = ${racks.id} and ${bins.deletedAt} is null
        )`,
      })
      .from(racks)
      .innerJoin(zones, eq(zones.id, racks.zoneId))
      .innerJoin(warehouses, eq(warehouses.id, zones.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(racks)
      .innerJoin(zones, eq(zones.id, racks.zoneId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getRackById(tenantId: string, id: string) {
  const rack = await db.query.racks.findFirst({
    where: and(eq(racks.id, id), eq(racks.tenantId, tenantId), isNull(racks.deletedAt)),
  });
  if (!rack) throw new NotFoundError('Rack');
  return rack;
}

export async function createRack(tenantId: string, input: CreateRackInput, createdBy: string) {
  const zone = await getZoneById(tenantId, input.zoneId);
  try {
    const [rack] = await db.insert(racks).values({ ...input, tenantId, createdBy }).returning();
    return rack!;
  } catch (error) {
    asConflict(error, `Rack code ${input.code} already exists in zone ${zone.code}`);
  }
}

export async function updateRack(tenantId: string, id: string, input: UpdateRackInput, updatedBy: string) {
  const existing = await getRackById(tenantId, id);
  try {
    const [updated] = await db
      .update(racks)
      .set({ ...input, updatedBy, updatedAt: new Date() })
      .where(and(eq(racks.id, id), eq(racks.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    asConflict(error, `Rack code ${input.code} already exists in this zone`);
  }
}

export async function deleteRack(tenantId: string, id: string, deletedBy: string) {
  const existing = await getRackById(tenantId, id);

  const binCount = (
    await db
      .select({ total: count() })
      .from(bins)
      .where(and(eq(bins.rackId, id), eq(bins.tenantId, tenantId), isNull(bins.deletedAt)))
  )[0]?.total ?? 0;

  if (binCount > 0) {
    throw new ConflictError(`Rack ${existing.code} still holds ${binCount} bin(s). Remove them first.`);
  }

  const shelfCount = (
    await db
      .select({ total: count() })
      .from(shelves)
      .where(and(eq(shelves.rackId, id), eq(shelves.tenantId, tenantId), isNull(shelves.deletedAt)))
  )[0]?.total ?? 0;

  if (shelfCount > 0) {
    throw new ConflictError(`Rack ${existing.code} still holds ${shelfCount} shelf/shelves. Remove them first.`);
  }

  await db
    .update(racks)
    .set({ deletedAt: new Date(), updatedBy: deletedBy })
    .where(and(eq(racks.id, id), eq(racks.tenantId, tenantId)));

  return existing;
}

/* ------------------------------------------------------------------ */
/* Shelves (optional level between Rack and Bin)                      */
/* ------------------------------------------------------------------ */

export async function listShelves(tenantId: string, query: ShelfListQuery) {
  const conditions = [eq(shelves.tenantId, tenantId), isNull(shelves.deletedAt)];
  if (query.search) conditions.push(ilike(shelves.name, `%${query.search}%`));
  if (query.rackId) conditions.push(eq(shelves.rackId, query.rackId));
  if (query.isActive !== undefined) conditions.push(eq(shelves.isActive, query.isActive));
  const where = and(...conditions);

  const sortColumn = { code: shelves.code, name: shelves.name, createdAt: shelves.createdAt }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: shelves.id,
        rackId: shelves.rackId,
        rackCode: racks.code,
        code: shelves.code,
        name: shelves.name,
        isActive: shelves.isActive,
        createdAt: shelves.createdAt,
        binCount: sql<number>`(
          select count(*)::int from ${bins}
          where ${bins.shelfId} = ${shelves.id} and ${bins.deletedAt} is null
        )`,
      })
      .from(shelves)
      .innerJoin(racks, eq(racks.id, shelves.rackId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(shelves).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getShelfById(tenantId: string, id: string) {
  const shelf = await db.query.shelves.findFirst({
    where: and(eq(shelves.id, id), eq(shelves.tenantId, tenantId), isNull(shelves.deletedAt)),
  });
  if (!shelf) throw new NotFoundError('Shelf');
  return shelf;
}

export async function createShelf(tenantId: string, input: CreateShelfInput, createdBy: string) {
  const rack = await getRackById(tenantId, input.rackId);
  try {
    const [shelf] = await db.insert(shelves).values({ ...input, tenantId, createdBy }).returning();
    return shelf!;
  } catch (error) {
    asConflict(error, `Shelf code ${input.code} already exists in rack ${rack.code}`);
  }
}

export async function updateShelf(tenantId: string, id: string, input: UpdateShelfInput, updatedBy: string) {
  const existing = await getShelfById(tenantId, id);
  try {
    const [updated] = await db
      .update(shelves)
      .set({ ...input, updatedBy, updatedAt: new Date() })
      .where(and(eq(shelves.id, id), eq(shelves.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    asConflict(error, `Shelf code ${input.code} already exists in this rack`);
  }
}

export async function deleteShelf(tenantId: string, id: string, deletedBy: string) {
  const existing = await getShelfById(tenantId, id);

  const binCount = (
    await db
      .select({ total: count() })
      .from(bins)
      .where(and(eq(bins.shelfId, id), eq(bins.tenantId, tenantId), isNull(bins.deletedAt)))
  )[0]?.total ?? 0;

  if (binCount > 0) {
    throw new ConflictError(`Shelf ${existing.code} still holds ${binCount} bin(s). Remove them first.`);
  }

  await db
    .update(shelves)
    .set({ deletedAt: new Date(), updatedBy: deletedBy })
    .where(and(eq(shelves.id, id), eq(shelves.tenantId, tenantId)));

  return existing;
}

/* ------------------------------------------------------------------ */
/* Bins                                                                */
/* ------------------------------------------------------------------ */

/** Resolves the full `WAREHOUSE/ZONE/RACK/BIN` address for a bin under a rack. */
async function buildLocationCode(tenantId: string, rackId: string, binCode: string) {
  const [row] = await db
    .select({
      rackCode: racks.code,
      zoneCode: zones.code,
      warehouseCode: warehouses.code,
    })
    .from(racks)
    .innerJoin(zones, eq(zones.id, racks.zoneId))
    .innerJoin(warehouses, eq(warehouses.id, zones.warehouseId))
    .where(and(eq(racks.id, rackId), eq(racks.tenantId, tenantId), isNull(racks.deletedAt)))
    .limit(1);

  if (!row) throw new NotFoundError('Rack');
  return `${row.warehouseCode}/${row.zoneCode}/${row.rackCode}/${binCode}`;
}

export async function listBins(tenantId: string, query: BinListQuery) {
  const conditions = [eq(bins.tenantId, tenantId), isNull(bins.deletedAt)];
  if (query.search) {
    conditions.push(ilike(bins.locationCode, `%${query.search}%`));
  }
  if (query.rackId) conditions.push(eq(bins.rackId, query.rackId));
  if (query.zoneId) conditions.push(eq(racks.zoneId, query.zoneId));
  if (query.warehouseId) conditions.push(eq(zones.warehouseId, query.warehouseId));
  if (query.status) conditions.push(eq(bins.status, query.status));
  if (query.binType) conditions.push(eq(bins.binType, query.binType));
  if (query.isActive !== undefined) conditions.push(eq(bins.isActive, query.isActive));
  const where = and(...conditions);

  const sortColumn = { code: bins.locationCode, name: bins.code, createdAt: bins.createdAt }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: bins.id,
        rackId: bins.rackId,
        rackCode: racks.code,
        zoneId: racks.zoneId,
        zoneCode: zones.code,
        warehouseId: zones.warehouseId,
        warehouseName: warehouses.name,
        code: bins.code,
        name: bins.name,
        locationCode: bins.locationCode,
        binType: bins.binType,
        status: bins.status,
        capacity: bins.capacity,
        capacityUom: bins.capacityUom,
        rowPosition: bins.rowPosition,
        columnPosition: bins.columnPosition,
        isActive: bins.isActive,
        createdAt: bins.createdAt,
      })
      .from(bins)
      .innerJoin(racks, eq(racks.id, bins.rackId))
      .innerJoin(zones, eq(zones.id, racks.zoneId))
      .innerJoin(warehouses, eq(warehouses.id, zones.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(bins)
      .innerJoin(racks, eq(racks.id, bins.rackId))
      .innerJoin(zones, eq(zones.id, racks.zoneId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getBinById(tenantId: string, id: string) {
  const bin = await db.query.bins.findFirst({
    where: and(eq(bins.id, id), eq(bins.tenantId, tenantId), isNull(bins.deletedAt)),
  });
  if (!bin) throw new NotFoundError('Bin');
  return bin;
}

export async function createBin(tenantId: string, input: CreateBinInput, createdBy: string) {
  const locationCode = await buildLocationCode(tenantId, input.rackId, input.code);
  if (input.shelfId) {
    const shelf = await getShelfById(tenantId, input.shelfId);
    if (shelf.rackId !== input.rackId) throw new ConflictError('That shelf belongs to a different rack');
  }
  const { capacity, ...rest } = input;
  try {
    const [bin] = await db
      .insert(bins)
      .values({ ...rest, capacity: capacity?.toFixed(4), tenantId, locationCode, createdBy })
      .returning();
    return bin!;
  } catch (error) {
    asConflict(error, `Bin ${locationCode} already exists`);
  }
}

export async function updateBin(tenantId: string, id: string, input: UpdateBinInput, updatedBy: string) {
  const existing = await getBinById(tenantId, id);
  // Renaming the bin changes its printed address, so the denormalised code
  // has to be rebuilt rather than left pointing at the old label.
  const locationCode =
    input.code && input.code !== existing.code
      ? await buildLocationCode(tenantId, existing.rackId, input.code)
      : undefined;

  const { capacity, ...rest } = input;
  try {
    const [updated] = await db
      .update(bins)
      .set({
        ...rest,
        ...(capacity === undefined ? {} : { capacity: capacity.toFixed(4) }),
        ...(locationCode ? { locationCode } : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(bins.id, id), eq(bins.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    asConflict(error, `Bin ${locationCode ?? existing.locationCode} already exists`);
  }
}

export async function deleteBin(tenantId: string, id: string, deletedBy: string) {
  const existing = await getBinById(tenantId, id);
  await db
    .update(bins)
    .set({ deletedAt: new Date(), updatedBy: deletedBy })
    .where(and(eq(bins.id, id), eq(bins.tenantId, tenantId)));
  return existing;
}

/**
 * Creates a grid of bins across a rack in one transaction.
 *
 * Codes that already exist are skipped rather than failing the batch — the
 * common case is extending a rack that was generated at a smaller size, and
 * aborting the whole run because row 1 exists would make that impossible.
 */
export async function generateBins(tenantId: string, input: GenerateBinsInput, createdBy: string) {
  const rack = await getRackById(tenantId, input.rackId);
  if (input.shelfId) {
    const shelf = await getShelfById(tenantId, input.shelfId);
    if (shelf.rackId !== input.rackId) throw new ConflictError('That shelf belongs to a different rack');
  }

  const pad = (value: number) => String(value).padStart(2, '0');
  const candidates: { code: string; rowPosition: number; columnPosition: number }[] = [];
  for (let row = 1; row <= input.rows; row += 1) {
    for (let column = 1; column <= input.columns; column += 1) {
      candidates.push({
        code: `${input.prefix}${input.prefix ? '-' : ''}${pad(row)}-${pad(column)}`.toUpperCase(),
        rowPosition: row,
        columnPosition: column,
      });
    }
  }

  const existing = await db
    .select({ code: bins.code })
    .from(bins)
    .where(and(eq(bins.tenantId, tenantId), eq(bins.rackId, input.rackId), isNull(bins.deletedAt)));
  const taken = new Set(existing.map((row) => row.code));

  const toCreate = candidates.filter((candidate) => !taken.has(candidate.code));
  if (toCreate.length === 0) {
    throw new ConflictError(`Rack ${rack.code} already has every bin in that ${input.rows}×${input.columns} grid.`);
  }

  const prefixPath = await buildLocationCode(tenantId, input.rackId, '');

  const created = await db
    .insert(bins)
    .values(
      toCreate.map((candidate) => ({
        tenantId,
        rackId: input.rackId,
        shelfId: input.shelfId,
        code: candidate.code,
        locationCode: `${prefixPath}${candidate.code}`,
        binType: input.binType,
        capacity: input.capacity?.toFixed(4),
        capacityUom: input.capacityUom,
        rowPosition: candidate.rowPosition,
        columnPosition: candidate.columnPosition,
        createdBy,
      })),
    )
    .returning();

  // Keep the rack's declared shape in step with what it actually holds.
  await db
    .update(racks)
    .set({
      rows: Math.max(rack.rows ?? 0, input.rows),
      columns: Math.max(rack.columns ?? 0, input.columns),
      updatedBy: createdBy,
      updatedAt: new Date(),
    })
    .where(and(eq(racks.id, input.rackId), eq(racks.tenantId, tenantId)));

  return { created: created.length, skipped: candidates.length - toCreate.length, bins: created };
}

/** Warehouse → zones → racks → bin counts, for the location tree. */
export async function getLocationTree(tenantId: string, warehouseId: string) {
  const warehouse = await db.query.warehouses.findFirst({
    where: and(eq(warehouses.id, warehouseId), eq(warehouses.tenantId, tenantId), isNull(warehouses.deletedAt)),
  });
  if (!warehouse) throw new NotFoundError('Warehouse');

  const zoneRows = await db
    .select()
    .from(zones)
    .where(and(eq(zones.tenantId, tenantId), eq(zones.warehouseId, warehouseId), isNull(zones.deletedAt)))
    .orderBy(asc(zones.code));

  if (zoneRows.length === 0) return { warehouse, zones: [] };

  const rackRows = await db
    .select()
    .from(racks)
    .where(
      and(
        eq(racks.tenantId, tenantId),
        inArray(racks.zoneId, zoneRows.map((zone) => zone.id)),
        isNull(racks.deletedAt),
      ),
    )
    .orderBy(asc(racks.code));

  const binCounts = rackRows.length
    ? await db
        .select({
          rackId: bins.rackId,
          total: count(),
          available: sql<number>`sum(case when ${bins.status} = 'AVAILABLE' then 1 else 0 end)::int`,
        })
        .from(bins)
        .where(
          and(
            eq(bins.tenantId, tenantId),
            inArray(bins.rackId, rackRows.map((rack) => rack.id)),
            isNull(bins.deletedAt),
          ),
        )
        .groupBy(bins.rackId)
    : [];

  const countsByRack = new Map(binCounts.map((row) => [row.rackId, row]));

  const shelfRows = rackRows.length
    ? await db
        .select()
        .from(shelves)
        .where(and(eq(shelves.tenantId, tenantId), inArray(shelves.rackId, rackRows.map((rack) => rack.id)), isNull(shelves.deletedAt)))
        .orderBy(asc(shelves.code))
    : [];

  const shelfBinCounts = shelfRows.length
    ? await db
        .select({ shelfId: bins.shelfId, total: count() })
        .from(bins)
        .where(
          and(
            eq(bins.tenantId, tenantId),
            inArray(bins.shelfId, shelfRows.map((shelf) => shelf.id)),
            isNull(bins.deletedAt),
          ),
        )
        .groupBy(bins.shelfId)
    : [];
  const binCountByShelf = new Map(shelfBinCounts.map((row) => [row.shelfId, row.total]));

  return {
    warehouse,
    zones: zoneRows.map((zone) => ({
      ...zone,
      racks: rackRows
        .filter((rack) => rack.zoneId === zone.id)
        .map((rack) => ({
          ...rack,
          binCount: countsByRack.get(rack.id)?.total ?? 0,
          availableBinCount: countsByRack.get(rack.id)?.available ?? 0,
          shelves: shelfRows
            .filter((shelf) => shelf.rackId === rack.id)
            .map((shelf) => ({ ...shelf, binCount: binCountByShelf.get(shelf.id) ?? 0 })),
        })),
    })),
  };
}
