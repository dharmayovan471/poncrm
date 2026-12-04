import { Component, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { LocationService } from '../../inventory/services/location.service';
import type { BinListRow } from '../../inventory/models/location.models';
import type { PickTaskRow } from '../models/warehouse-ops.models';
import { PickTaskService } from '../services/warehouse-ops.service';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-pick-task-list',
  imports: [UnitPipe, FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent,],
  templateUrl: './pick-task-list.component.html',
})
export class PickTaskListComponent {
  private readonly pickService = inject(PickTaskService);
  private readonly locationService = inject(LocationService);
  private readonly toast = inject(ToastService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly tasks = signal<PickTaskRow[]>([]);
  protected readonly statusFilter = signal<'PENDING' | 'PARTIAL' | 'COMPLETED' | ''>('PENDING');

  protected readonly confirmingTaskId = signal<string | null>(null);
  protected readonly availableBins = signal<BinListRow[]>([]);
  protected readonly selectedBinId = signal('');
  protected readonly pickedQuantity = signal<number | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.pickService.list({ status: this.statusFilter() || undefined, pageSize: 100 }).subscribe({
      next: (res) => {
        if (res.success) {
          this.tasks.set(res.data.items);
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

  protected onStatusFilterChange(value: string): void {
    this.statusFilter.set(value as 'PENDING' | 'PARTIAL' | 'COMPLETED' | '');
    this.load();
  }

  protected startConfirm(task: PickTaskRow): void {
    this.confirmingTaskId.set(task.id);
    this.selectedBinId.set(task.suggestedBinId ?? '');
    this.pickedQuantity.set(Number(task.requestedQuantity) - Number(task.pickedQuantity));
    this.locationService.listBins({ warehouseId: task.warehouseId, pageSize: 200, sortBy: 'code', sortDir: 'asc' }).subscribe({
      next: (res) => {
        if (res.success) this.availableBins.set(res.data.items);
      },
    });
  }

  protected cancelConfirm(): void {
    this.confirmingTaskId.set(null);
  }

  protected confirm(task: PickTaskRow): void {
    const quantity = this.pickedQuantity();
    if (quantity === null || quantity < 0) {
      this.toast.error('Enter the quantity actually picked.');
      return;
    }
    this.busy.set(true);
    this.pickService
      .confirm(task.id, { actualBinId: this.selectedBinId() || undefined, pickedQuantity: quantity })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success(res.data.shortPicked ? 'Pick recorded as a short pick.' : 'Pick confirmed.');
            this.confirmingTaskId.set(null);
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
}
