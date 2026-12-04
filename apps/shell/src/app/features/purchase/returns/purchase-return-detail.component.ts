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
import type { PurchaseReturn } from '../models/purchase.models';
import { PurchaseReturnService } from '../services/purchase.service';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Read-only. A posted return has already written immutable ledger entries, so
 * it cannot be edited — reversing one means receiving the goods back in.
 */
@Component({
  selector: 'app-purchase-return-detail',
  imports: [UnitPipe, DatePipe, RouterLink, MatButtonModule, MatIconModule, MatProgressSpinnerModule, StatusChipComponent, BreadcrumbComponent],
  templateUrl: './purchase-return-detail.component.html',
})
export class PurchaseReturnDetailComponent {
  private readonly returnService = inject(PurchaseReturnService);
  private readonly route = inject(ActivatedRoute);

  protected readonly returnId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly purchaseReturn = signal<PurchaseReturn | null>(null);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.returnService.get(this.returnId).subscribe({
      next: (res) => {
        if (res.success) {
          this.purchaseReturn.set(res.data);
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
