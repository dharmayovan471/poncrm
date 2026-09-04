import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CountryListQuery,
  CreateDistrictInput,
  DistrictListQuery,
  StateListQuery,
  UpdateDistrictInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from './api.service';

export interface Country {
  id: string;
  code: string;
  name: string;
}

export interface State {
  id: string;
  countryId: string;
  code: string | null;
  name: string;
}

export interface District {
  id: string;
  stateId: string;
  name: string;
  isActive: boolean;
}

/** Global reference data (Country/State/District) — the same list regardless of tenant. */
@Injectable({ providedIn: 'root' })
export class GeoService {
  private readonly api = inject(ApiService);

  countries(filters: Partial<CountryListQuery> = {}): Observable<ApiResponse<Country[]>> {
    return this.api.get<Country[]>('/masters/countries', filters as ApiQueryParams);
  }
  states(filters: Partial<StateListQuery> = {}): Observable<ApiResponse<State[]>> {
    return this.api.get<State[]>('/masters/states', filters as ApiQueryParams);
  }
  districts(filters: Partial<DistrictListQuery> = {}): Observable<ApiResponse<District[]>> {
    return this.api.get<District[]>('/masters/districts', filters as ApiQueryParams);
  }
  createDistrict(input: CreateDistrictInput): Observable<ApiResponse<District>> {
    return this.api.post<District>('/masters/districts', input);
  }
  updateDistrict(id: string, input: UpdateDistrictInput): Observable<ApiResponse<District>> {
    return this.api.patch<District>(`/masters/districts/${id}`, input);
  }
}
