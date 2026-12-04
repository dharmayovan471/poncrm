import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Rfq } from '../models/procurement.models';
import { RfqService } from '../services/procurement.service';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-rfq-detail',
  imports: [UnitPipe, DatePipe, RouterLink, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './rfq-detail.component.html',
})
export class RfqDetailComponent {
  private readonly rfqService = inject(RfqService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);

  protected readonly rfqId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly rfq = signal<Rfq | null>(null);

  protected readonly canSend = computed(() => this.rfq()?.status === 'DRAFT');
  protected readonly canCompare = computed(() => (this.rfq()?.quotations.length ?? 0) > 0);
  protected readonly respondedCount = computed(() => this.rfq()?.suppliers.filter((s) => s.respondedAt).length ?? 0);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.rfqService.get(this.rfqId).subscribe({
      next: (res) => {
        if (res.success) {
          this.rfq.set(res.data);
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

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected send(): void {
    confirmDialog(this.dialog, {
      title: 'Issue this RFQ',
      message:
        'Mark this RFQ as issued to its suppliers? This records the issue so responses can be tracked — it does not email anyone yet.',
      confirmLabel: 'Issue RFQ',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.rfqService.send(this.rfqId).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.rfq.set(res.data);
            this.toast.success('RFQ issued.');
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected recordQuotation(supplierId?: string): void {
    void this.router.navigate(['/purchase/quotations', 'new'], {
      queryParams: { rfqId: this.rfqId, ...(supplierId ? { supplierId } : {}) },
    });
  }

  protected compare(): void {
    void this.router.navigate(['/purchase/rfqs', this.rfqId, 'comparison']);
  }
}