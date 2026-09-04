import { DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { WarehouseDashboardData } from '../models/warehouse-ops.models';
import { WarehouseDashboardService } from '../services/warehouse-ops.service';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-warehouse-dashboard',
  imports: [RouterLink, DecimalPipe, FormsModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './warehouse-dashboard.component.html',
})
export class WarehouseDashboardComponent {
  private readonly dashboardService = inject(WarehouseDashboardService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<WarehouseDashboardData | null>(null);
  protected readonly slowMovingThresholdDays = signal(90);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.dashboardService.load(this.slowMovingThresholdDays()).subscribe({
      next: (res) => {
        if (res.success) {
          this.data.set(res.data);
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

  protected relativeAge(iso: string): string {
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  }
}
