import { DatePipe } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';

import { HasPermissionDirective } from '../../../../core/auth/has-permission.directive';
import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import type { NegotiationListRow } from '../../models/sales.models';
import { NegotiationService } from '../../services/sales.service';

const STATUS_STYLES: Record<string, string> = {
  OPEN: 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  UNDER_DISCUSSION: 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  CUSTOMER_COUNTER_OFFER: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  INTERNAL_REVIEW: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  APPROVED: 'bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300',
  ACCEPTED: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300',
  CLOSED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
};

/** Negotiations raised against one quotation — spec §5's "negotiation should not be a simple text field", listed here with a link into each's full timeline. */
@Component({
  selector: 'app-negotiations-panel',
  imports: [DatePipe, HasPermissionDirective, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './negotiations-panel.component.html',
})
export class NegotiationsPanelComponent implements OnChanges {
  @Input() quotationId!: string;
  @Input() canStartNegotiation = false;

  private readonly negotiationService = inject(NegotiationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly loading = signal(false);
  protected readonly negotiations = signal<NegotiationListRow[]>([]);
  protected readonly statusStyle = (status: string) => STATUS_STYLES[status] ?? STATUS_STYLES['CLOSED'];

  ngOnChanges(): void {
    if (this.quotationId) this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.negotiationService.list({ quotationId: this.quotationId, pageSize: 50 }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          this.negotiations.set(res.data.items);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected startNegotiation(): void {
    void this.router.navigate(['/sales/negotiations', 'new'], { queryParams: { quotationId: this.quotationId } });
  }

  protected openNegotiation(id: string): void {
    void this.router.navigate(['/sales/negotiations', id]);
  }
}
