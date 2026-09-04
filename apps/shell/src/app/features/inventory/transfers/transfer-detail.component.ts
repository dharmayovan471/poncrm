import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormArray, FormBuilder, ReactiveFormsModule, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute } from '@angular/router';
import { TRANSFER_DISPATCHABLE_STATUSES, TRANSFER_RECEIVABLE_STATUSES } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import type { StockTransfer } from '../models/stock-operations.models';
import { StockTransferService } from '../services/stock-operations.service';

type LoadState = 'loading' | 'ready' | 'error';
type Panel = 'none' | 'dispatch' | 'receive';

const STATUS_CLASS: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  APPROVED: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  DISPATCHED: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  PARTIALLY_RECEIVED: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  COMPLETED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  CANCELLED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

/**
 * A transfer moves in two steps and this screen makes that visible: stock
 * leaves the source on dispatch and sits in transit — belonging to neither
 * warehouse's on-hand balance — until someone receives it.
 */
@Component({
  selector: 'app-transfer-detail',
  imports: [DatePipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './transfer-detail.component.html',
})
export class TransferDetailComponent {
  private readonly transferService = inject(StockTransferService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);

  protected readonly transferId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly transfer = signal<StockTransfer | null>(null);
  protected readonly panel = signal<Panel>('none');

  protected readonly canApprove = computed(() => this.transfer()?.status === 'DRAFT');
  protected readonly canDispatch = computed(() => {
    const status = this.transfer()?.status;
    return status !== undefined && (TRANSFER_DISPATCHABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canReceive = computed(() => {
    const status = this.transfer()?.status;
    return status !== undefined && (TRANSFER_RECEIVABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canCancel = computed(() => {
    const status = this.transfer()?.status;
    return status === 'DRAFT' || status === 'APPROVED';
  });

  protected readonly totalInTransit = computed(() =>
    (this.transfer()?.items ?? []).reduce((sum, item) => sum + item.inTransit, 0),
  );

  protected readonly lineForm: FormGroup = this.fb.group({ items: this.fb.array([]) });

  protected get lines(): FormArray {
    return this.lineForm.get('items') as FormArray;
  }

  constructor() {
    this.load();
  }

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? STATUS_CLASS['DRAFT']!;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected load(): void {
    this.state.set('loading');
    this.transferService.get(this.transferId).subscribe({
      next: (res) => {
        if (res.success) {
          this.transfer.set(res.data);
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

  /** Seeds the line form with whatever the chosen step can move. */
  protected openPanel(panel: Exclude<Panel, 'none'>): void {
    const items = this.transfer()?.items ?? [];
    this.lines.clear();
    for (const item of items) {
      const max = panel === 'dispatch' ? item.pendingDispatch : item.inTransit;
      this.lines.push(this.fb.group({ transferItemId: [item.id], quantity: [max] }));
    }
    this.panel.set(panel);
  }

  protected maxFor(index: number): number {
    const item = this.transfer()?.items?.[index];
    if (!item) return 0;
    return this.panel() === 'dispatch' ? item.pendingDispatch : item.inTransit;
  }

  protected overMax(index: number): boolean {
    const value = Number((this.lines.at(index).value as Record<string, unknown>)['quantity']) || 0;
    return value > this.maxFor(index);
  }

  protected approve(): void {
    this.busy.set(true);
    this.transferService.approve(this.transferId).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.transfer.set(res.data);
          this.toast.success('Transfer approved.');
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

  protected submitPanel(): void {
    const mode = this.panel();
    if (mode === 'none') return;

    const raw = (this.lineForm.getRawValue() as { items: Record<string, unknown>[] }).items;
    const moving = raw.filter((line) => Number(line['quantity']) > 0);
    if (moving.length === 0) {
      this.toast.error('Enter a quantity on at least one line.');
      return;
    }

    this.busy.set(true);
    const today = new Date().toISOString().slice(0, 10);
    const request =
      mode === 'dispatch'
        ? this.transferService.dispatch(this.transferId, {
            dispatchDate: today,
            items: moving.map((l) => ({ transferItemId: String(l['transferItemId']), dispatchQuantity: Number(l['quantity']) })),
          })
        : this.transferService.receive(this.transferId, {
            receiptDate: today,
            items: moving.map((l) => ({ transferItemId: String(l['transferItemId']), receiveQuantity: Number(l['quantity']) })),
          });

    request.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.transfer.set(res.data);
          this.panel.set('none');
          this.toast.success(mode === 'dispatch' ? 'Dispatched — stock is now in transit.' : 'Received into the destination warehouse.');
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

  protected cancelTransfer(): void {
    promptDialog(this.dialog, {
      title: 'Cancel transfer',
      label: 'Reason',
      confirmLabel: 'Cancel transfer',
    }).subscribe((reason) => {
      if (!reason) return;
      this.busy.set(true);
      this.transferService.cancel(this.transferId, { reason }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.transfer.set(res.data);
            this.toast.success('Transfer cancelled.');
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
}
