import { Injectable, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api/api.service';

export type UnitKind = 'stock' | 'purchase' | 'sales';

interface UnitsMap {
  uoms: Record<string, string>;
  products: Record<string, { stock: string | null; purchase: string | null; sales: string | null }>;
}

/**
 * Unit codes (Nos, Kg, Tons...) for products and unit ids, loaded once per
 * session and refreshed when a screen asks (e.g. after adding a product).
 */
@Injectable({ providedIn: 'root' })
export class UnitService {
  private readonly api = inject(ApiService);
  private readonly map = signal<UnitsMap>({ uoms: {}, products: {} });
  private loading = false;
  private loadedAt = 0;

  /** Loads the map if it is missing or older than five minutes. Cheap to call often. */
  ensure(): void {
    if (this.loading || Date.now() - this.loadedAt < 5 * 60_000) return;
    this.loading = true;
    this.api.get<UnitsMap>('/units').subscribe({
      next: (res) => {
        this.loading = false;
        this.loadedAt = Date.now();
        if (res.success) this.map.set(res.data);
      },
      error: () => (this.loading = false),
    });
  }

  /** A product's unit: the stock unit, or its purchase / sales unit when it has one. */
  forProduct(productId: string | null | undefined, kind: UnitKind = 'stock'): string {
    if (!productId) return '';
    this.ensure();
    return this.map().products[productId]?.[kind] ?? '';
  }

  /** Code of a unit id (lines that carry their own unit). */
  code(uomId: string | null | undefined): string {
    if (!uomId) return '';
    this.ensure();
    return this.map().uoms[uomId] ?? '';
  }
}
