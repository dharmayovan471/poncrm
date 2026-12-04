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
import type { Grn } from '../models/purchase.models';
import { GrnService } from '../services/purchase.service';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Read-only by design. A posted GRN has already written immutable stock
 * ledger entries, so it cannot be edited or deleted — a correction is a
 * Purchase Return (later phase).
 */
@Component({
  selector: 'app-grn-detail',
  imports: [UnitPipe, DatePipe, RouterLink, MatButtonModule, MatIconModule, MatProgressSpinnerModule, StatusChipComponent, BreadcrumbComponent],
  templateUrl: './grn-detail.component.html',
})
export class GrnDetailComponent {
  private readonly grnService = inject(GrnService);
  private readonly route = inject(ActivatedRoute);

  protected readonly grnId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly grn = signal<Grn | null>(null);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.grnService.get(this.grnId).subscribe({
      next: (res) => {
        if (res.success) {
          this.grn.set(res.data);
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
