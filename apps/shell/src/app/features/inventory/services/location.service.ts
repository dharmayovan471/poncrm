import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  BinListQuery,
  CreateBinInput,
  CreateRackInput,
  CreateShelfInput,
  CreateZoneInput,
  GenerateBinsInput,
  Paginated,
  ShelfListQuery,
  UpdateBinInput,
  UpdateRackInput,
  UpdateShelfInput,
  UpdateZoneInput,
  ZoneListQuery,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { Bin, BinListRow, LocationTree, Rack, Shelf, Zone, ZoneListRow } from '../models/location.models';

@Injectable({ providedIn: 'root' })
export class LocationService {
  private readonly api = inject(ApiService);

  /** Zones → racks → bin counts for one warehouse. */
  tree(warehouseId: string): Observable<ApiResponse<LocationTree>> {
    return this.api.get<LocationTree>(`/warehouses/${warehouseId}/tree`);
  }

  listZones(filters: Partial<ZoneListQuery>): Observable<ApiResponse<Paginated<ZoneListRow>>> {
    return this.api.get<Paginated<ZoneListRow>>('/warehouses/zones', filters as ApiQueryParams);
  }
  createZone(body: CreateZoneInput): Observable<ApiResponse<Zone>> {
    return this.api.post<Zone>('/warehouses/zones', body);
  }
  updateZone(id: string, body: UpdateZoneInput): Observable<ApiResponse<Zone>> {
    return this.api.patch<Zone>(`/warehouses/zones/${id}`, body);
  }
  deleteZone(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/warehouses/zones/${id}`);
  }

  createRack(body: CreateRackInput): Observable<ApiResponse<Rack>> {
    return this.api.post<Rack>('/warehouses/racks', body);
  }
  updateRack(id: string, body: UpdateRackInput): Observable<ApiResponse<Rack>> {
    return this.api.patch<Rack>(`/warehouses/racks/${id}`, body);
  }
  deleteRack(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/warehouses/racks/${id}`);
  }

  listShelves(filters: Partial<ShelfListQuery>): Observable<ApiResponse<Paginated<Shelf>>> {
    return this.api.get<Paginated<Shelf>>('/warehouses/shelves', filters as ApiQueryParams);
  }
  createShelf(body: CreateShelfInput): Observable<ApiResponse<Shelf>> {
    return this.api.post<Shelf>('/warehouses/shelves', body);
  }
  updateShelf(id: string, body: UpdateShelfInput): Observable<ApiResponse<Shelf>> {
    return this.api.patch<Shelf>(`/warehouses/shelves/${id}`, body);
  }
  deleteShelf(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/warehouses/shelves/${id}`);
  }

  listBins(filters: Partial<BinListQuery>): Observable<ApiResponse<Paginated<BinListRow>>> {
    return this.api.get<Paginated<BinListRow>>('/warehouses/bins', filters as ApiQueryParams);
  }
  createBin(body: CreateBinInput): Observable<ApiResponse<Bin>> {
    return this.api.post<Bin>('/warehouses/bins', body);
  }
  updateBin(id: string, body: UpdateBinInput): Observable<ApiResponse<Bin>> {
    return this.api.patch<Bin>(`/warehouses/bins/${id}`, body);
  }
  deleteBin(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/warehouses/bins/${id}`);
  }
  /** Fills a rack with a grid of bins in one call. */
  generateBins(body: GenerateBinsInput): Observable<ApiResponse<{ created: number; skipped: number }>> {
    return this.api.post<{ created: number; skipped: number }>('/warehouses/bins/generate', body);
  }
}
