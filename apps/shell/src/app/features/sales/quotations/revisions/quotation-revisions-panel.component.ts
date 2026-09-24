import { DatePipe } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';

import { HasPermissionDirective } from '../../../../core/auth/has-permission.directive';
import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import type { QuotationRevision, RevisionComparison } from '../../models/sales.models';
import { QuotationRevisionService } from '../../services/sales.service';

/**
 * Revision history for one quotation, embedded on its detail page — spec §2/§3:
 * the full trail of "never overwritten" versions, with a compare view between
 * any two of them. Shown only once a quotation has left DRAFT, matching the
 * server's own rule that a draft is still freely editable and never revisioned.
 */
@Component({
  selector: 'app-quotation-revisions-panel',
  imports: [DatePipe, FormsModule, HasPermissionDirective, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './quotation-revisions-panel.component.html',
})
export class QuotationRevisionsPanelComponent implements OnChanges {
  @Input() quotationId!: string;
  @Input() quotationNumber = '';
  @Input() canCreateRevision = false;

  private readonly revisionService = inject(QuotationRevisionService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly loading = signal(false);
  protected readonly revisions = signal<QuotationRevision[]>([]);

  protected readonly compareFrom = signal<number | null>(null);
  protected readonly compareTo = signal<number | null>(null);
  protected readonly comparing = signal(false);
  protected readonly comparison = signal<RevisionComparison | null>(null);

  ngOnChanges(): void {
    if (this.quotationId) this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.revisionService.list(this.quotationId).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          this.revisions.set(res.data);
          // Default the compare picker to the two most recent revisions — the
          // comparison someone opening this panel almost always wants first.
          if (res.data.length >= 2) {
            this.compareFrom.set(res.data[1]!.revisionNumber);
            this.compareTo.set(res.data[0]!.revisionNumber);
          }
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

  protected createRevision(): void {
    void this.router.navigate(['/sales/quotations', this.quotationId, 'revise']);
  }

  protected runCompare(): void {
    const from = this.compareFrom();
    const to = this.compareTo();
    if (from === null || to === null) return;
    this.comparing.set(true);
    this.revisionService.compare(this.quotationId, from, to).subscribe({
      next: (res) => {
        this.comparing.set(false);
        if (res.success) {
          this.comparison.set(res.data);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.comparing.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected revLabel(n: number): string {
    return `Rev ${String(n).padStart(2, '0')}`;
  }
}
