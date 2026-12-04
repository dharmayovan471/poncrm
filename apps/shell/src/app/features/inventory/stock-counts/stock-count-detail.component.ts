import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { StockCount, StockCountItem } from '../models/stock-count.models';
import { StockCountService } from '../services/stock-count.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const STATUS_CLASS: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  IN_PROGRESS: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  APPROVED: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  COMPLETED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  CANCELLED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
};

@Component({
  selector: 'app-stock-count-detail',
  imports: [UnitPipe, DatePipe, FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './stock-count-detail.component.html',
})
export class StockCountDetailComponent {
  private readonly countService = inject(StockCountService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly count = signal<StockCount | null>(null);

  /** Local edits, keyed by line id, held until saved. */
  protected readonly entries = signal<Record<string, string>>({});
  protected readonly comments = signal('');

  private readonly id = this.route.snapshot.paramMap.get('id') ?? '';

  protected readonly editable = computed(() => {
    const status = this.count()?.status;
    return status === 'IN_PROGRESS' || status === 'DRAFT';
  });
  protected readonly canSubmit = computed(() => {
    const doc = this.count();
    return !!doc && doc.status === 'IN_PROGRESS' && this.uncountedCount() === 0;
  });
  protected readonly canDecide = computed(() => this.count()?.status === 'PENDING_APPROVAL');

  /** Counts lines with neither a saved value nor a pending entry. */
  protected readonly uncountedCount = computed(() => {
    const doc = this.count();
    if (!doc) return 0;
    const pending = this.entries();
    return doc.items.filter((item) => item.countedQuantity === null && !this.isFilled(pending[item.id])).length;
  });

  protected readonly dirtyCount = computed(() => Object.values(this.entries()).filter((v) => this.isFilled(v)).length);

  constructor() {
    this.load();
  }

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? STATUS_CLASS['DRAFT']!;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /**
   * `<input type="number">` hands ngModel a number (or null when cleared), not
   * the string the control's type suggests — so normalise before testing.
   */
  private isFilled(value: string | undefined): boolean {
    return value !== undefined && value !== null && String(value).trim() !== '';
  }

  /** Live variance for a line, preferring the unsaved entry over the stored value. */
  protected variance(item: StockCountItem): number | null {
    const pending = this.entries()[item.id];
    const counted = this.isFilled(pending) ? Number(pending) : item.countedQuantity === null ? null : Number(item.countedQuantity);
    if (counted === null || Number.isNaN(counted)) return null;
    return Math.round((counted - Number(item.systemQuantity)) * 10000) / 10000;
  }

  protected onEntryChange(itemId: string, value: string | number | null): void {
    this.entries.update((current) => ({ ...current, [itemId]: value === null ? '' : String(value) }));
  }

  protected entryValue(item: StockCountItem): string {
    const pending = this.entries()[item.id];
    if (pending !== undefined) return pending;
    return item.countedQuantity === null ? '' : String(Number(item.countedQuantity));
  }

  protected back(): void {
    void this.router.navigate(['/inventory/stock-counts']);
  }

  protected saveCounts(): void {
    const pending = this.entries();
    const items = Object.entries(pending)
      .filter(([, value]) => this.isFilled(value))
      .map(([itemId, value]) => ({ itemId, countedQuantity: Number(value) }));

    if (items.length === 0) {
      this.toast.error('Enter a counted quantity on at least one line.');
      return;
    }
    if (items.some((item) => Number.isNaN(item.countedQuantity) || item.countedQuantity < 0)) {
      this.toast.error('Counted quantities must be zero or more.');
      return;
    }

    this.busy.set(true);
    this.countService.recordCount(this.id, { items }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.count.set(res.data);
          this.entries.set({});
          this.toast.success(`${items.length} line(s) recorded.`);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected submit(): void {
    this.busy.set(true);
    this.countService.submit(this.id).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.count.set(res.data);
          this.toast.success('Count submitted for approval.');
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected decide(decision: 'APPROVED' | 'REJECTED'): void {
    this.busy.set(true);
    this.countService.decide(this.id, { decision, comments: this.comments() || undefined }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.count.set(res.data);
          this.comments.set('');
          const generated = res.data.adjustmentIds?.length ?? 0;
          this.toast.success(
            decision === 'APPROVED'
              ? generated > 0
                ? `Count approved — ${generated} adjustment(s) raised, awaiting posting.`
                : 'Count approved with no variances.'
              : 'Count sent back for recounting.',
          );
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected cancel(): void {
    this.busy.set(true);
    this.countService.cancel(this.id).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success('Count cancelled.');
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private load(): void {
    this.state.set('loading');
    this.countService.get(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.count.set(res.data);
          this.entries.set({});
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
