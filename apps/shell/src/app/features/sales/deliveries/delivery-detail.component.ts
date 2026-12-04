import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { Delivery } from '../models/sales.models';
import { DeliveryService } from '../services/sales.service';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Read-only by design. A posted delivery has already written immutable
 * stock ledger entries, so it cannot be edited or deleted — a correction is
 * a future Sales Return.
 */
@Component({
  selector: 'app-delivery-detail',
  imports: [UnitPipe, DatePipe, RouterLink, MatButtonModule, MatIconModule, MatProgressSpinnerModule, StatusChipComponent, BreadcrumbComponent],
  templateUrl: './delivery-detail.component.html',
  styleUrl: './delivery-detail.component.scss',
})
export class DeliveryDetailComponent {
  private readonly deliveryService = inject(DeliveryService);
  private readonly route = inject(ActivatedRoute);

  protected readonly deliveryId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly delivery = signal<Delivery | null>(null);

  constructor() {
    this.load();
  }

  /** Opens the browser print dialog against the A4 copy; "Save as PDF" produces the document. */
  protected print(): void {
    window.print();
  }

  protected companyAddress(): string {
    const c = this.delivery()?.company;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country].filter(Boolean).join(', ');
  }

  protected customerAddress(): string {
    const c = this.delivery()?.customer;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country].filter(Boolean).join(', ');
  }

  protected warehouseAddress(): string {
    const d = this.delivery();
    if (!d) return '';
    return [d.warehouseAddressLine1, [d.warehouseCity, d.warehouseState].filter(Boolean).join(', '), d.warehousePostalCode].filter(Boolean).join(', ');
  }

  protected load(): void {
    this.state.set('loading');
    this.deliveryService.get(this.deliveryId).subscribe({
      next: (res) => {
        if (res.success) {
          this.delivery.set(res.data);
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }
}
