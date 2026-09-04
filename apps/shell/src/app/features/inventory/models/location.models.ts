import type { BinStatus, BinType, ZoneType } from '@pon/shared';
import type { Numeric, Warehouse } from '../../purchase/models/purchase.models';

export interface Zone {
  id: string;
  warehouseId: string;
  code: string;
  name: string;
  description: string | null;
  zoneType: ZoneType;
  isActive: boolean;
  createdAt: string;
}

export interface Shelf {
  id: string;
  rackId: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
}

export interface ZoneListRow extends Zone {
  warehouseName: string;
  rackCount: number;
}

export interface Rack {
  id: string;
  zoneId: string;
  code: string;
  name: string;
  rows: number | null;
  columns: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface Bin {
  id: string;
  rackId: string;
  shelfId: string | null;
  code: string;
  name: string | null;
  /** Full scannable address, e.g. `MAIN/A/R01/B-04`. */
  locationCode: string;
  binType: BinType;
  status: BinStatus;
  capacity: Numeric | null;
  capacityUom: string | null;
  rowPosition: number | null;
  columnPosition: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface BinListRow extends Bin {
  rackCode: string;
  zoneId: string;
  zoneCode: string;
  warehouseId: string;
  warehouseName: string;
}

export interface LocationTreeShelf extends Shelf {
  binCount: number;
}

export interface LocationTreeRack extends Rack {
  binCount: number;
  availableBinCount: number;
  shelves: LocationTreeShelf[];
}

export interface LocationTreeZone extends Zone {
  racks: LocationTreeRack[];
}

export interface LocationTree {
  warehouse: Warehouse;
  zones: LocationTreeZone[];
}
