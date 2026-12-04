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
import type { PutawayTaskRow } from '../models/warehouse-ops.models';
import { PutawayTaskService } from '../services/warehouse-ops.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-putaway-task-list',
  imports: [UnitPipe, FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './putaway-task-list.component.html',
})
export class PutawayTaskListComponent {
  private readonly putawayService = inject(PutawayTaskService);
  private readonly locationService = inject(LocationService);
  private readonly toast = inject(ToastService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly tasks = signal<PutawayTaskRow[]>([]);
  protected readonly statusFilter = signal<'PENDING' | 'COMPLETED' | ''>('PENDING');

  protected readonly confirmingTaskId = signal<string | null>(null);
  protected readonly availableBins = signal<BinListRow[]>([]);
  protected readonly selectedBinId = signal('');
  protected readonly overrideReason = signal('');
  protected readonly busy = signal(false);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.putawayService.list({ status: this.statusFilter() || undefined, pageSize: 100 }).subscribe({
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
    this.statusFilter.set(value as 'PENDING' | 'COMPLETED' | '');
    this.load();
  }

  protected startConfirm(task: PutawayTaskRow): void {
    this.confirmingTaskId.set(task.id);
    this.selectedBinId.set(task.suggestedBinId ?? '');
    this.overrideReason.set('');
    this.locationService.listBins({ warehouseId: task.warehouseId, pageSize: 200, sortBy: 'code', sortDir: 'asc' }).subscribe({
      next: (res) => {
        if (res.success) this.availableBins.set(res.data.items);
      },
    });
  }

  protected cancelConfirm(): void {
    this.confirmingTaskId.set(null);
  }

  protected confirm(task: PutawayTaskRow): void {
    const actualBinId = this.selectedBinId();
    if (!actualBinId) {
      this.toast.error('Select a bin to put this stock away into.');
      return;
    }
    this.busy.set(true);
    this.putawayService
      .confirm(task.id, { actualBinId, overrideReason: this.overrideReason() || undefined })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success('Putaway confirmed.');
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
