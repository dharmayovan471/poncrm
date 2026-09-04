import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { CAMPAIGN_STATUSES, PERMISSIONS, type CampaignStatus, type PermissionCode } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
  type DataTableSortEvent,
} from '../../../shared/components/data-table/data-table.component';
import type { CrmMasterRow } from '../../crm/models/crm-master.models';
import { CrmMasterService } from '../../crm/services/crm-master.service';
import type { Campaign } from '../models/campaign.models';
import { CampaignService } from '../services/campaign.service';
import { campaignStatusClass } from '../campaign-status.util';

@Component({
  selector: 'app-campaign-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './campaign-list.component.html',
})
export class CampaignListComponent {
  private readonly campaignService = inject(CampaignService);
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly statuses = CAMPAIGN_STATUSES;
  protected readonly types = signal<CrmMasterRow[]>([]);
  protected readonly channels = signal<CrmMasterRow[]>([]);

  protected readonly searchTerm = signal('');
  protected readonly status = signal<CampaignStatus | ''>('');
  protected readonly campaignTypeId = signal('');
  protected readonly channelId = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<Campaign[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'campaignNumber', label: 'Number' },
    { key: 'campaignName', label: 'Campaign', sortable: true },
    { key: 'channelName', label: 'Channel' },
    { key: 'status', label: 'Status' },
    { key: 'startDate', label: 'Runs', sortable: true },
    { key: 'audience', label: 'Audience' },
    { key: 'plannedBudget', label: 'Budget', sortable: true },
    { key: 'spend', label: 'Spent' },
  ];

  protected readonly statusClass = campaignStatusClass;

  /** Presentation-only gating; the API enforces the same codes independently. */
  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });

    // The two lookups are independent — a missing channel list must not blank
    // the type list, so they are subscribed separately rather than joined.
    const lookup = { pageSize: 100, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    this.masterService.list('campaign-types', lookup).subscribe({
      next: (res) => { if (res.success) this.types.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('marketing-channels', lookup).subscribe({
      next: (res) => { if (res.success) this.channels.set(res.data.items); },
      error: () => undefined,
    });

    this.load();
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /** Percentage of the planned budget already spent, for the inline meter. */
  protected spendPercent(row: Campaign): number {
    const budget = Number(row.plannedBudget);
    if (!budget) return 0;
    return Math.min(100, (Number(row.actualExpense ?? 0) / budget) * 100);
  }

  protected overBudget(row: Campaign): boolean {
    return Number(row.actualExpense ?? 0) > Number(row.plannedBudget);
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  protected onSortChange(event: DataTableSortEvent): void {
    this.sortBy.set(event.sortBy);
    this.sortDir.set(event.sortDir);
    this.load();
  }

  protected onRowClick(row: Campaign): void {
    void this.router.navigate(['/marketing/campaigns', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/marketing/campaigns', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.campaignService
      .list({
        search: this.searchTerm() || undefined,
        status: this.status() || undefined,
        campaignTypeId: this.campaignTypeId() || undefined,
        channelId: this.channelId() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'campaignName' | 'startDate' | 'plannedBudget' | 'createdAt',
        sortDir: this.sortDir(),
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.rows.set(res.data.items);
            this.total.set(res.data.total);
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
}
