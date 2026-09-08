import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { LEAD_BEHAVIOURS, PERMISSIONS, type LeadBehaviour } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { AiScoreCellComponent } from '../../ai/shared/ai-score-cell.component';
import { AiService } from '../../ai/services/ai.service';
import type { AiPrediction } from '../../ai/models/ai.models';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
  type DataTableSortEvent,
} from '../../../shared/components/data-table/data-table.component';
import type { CrmMasterRow } from '../models/crm-master.models';
import type { Customer, CustomerDivision } from '../models/customer.models';
import type { Opportunity } from '../models/opportunity.models';
import { CrmMasterService } from '../services/crm-master.service';
import { CustomerDivisionService, CustomerService } from '../services/customer.service';
import { OpportunityService } from '../services/opportunity.service';

@Component({
  selector: 'app-opportunity-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent, AiScoreCellComponent],
  templateUrl: './opportunity-list.component.html',
})
export class OpportunityListComponent {
  private readonly opportunityService = inject(OpportunityService);
  private readonly masterService = inject(CrmMasterService);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();
  private readonly permissions = inject(PermissionService);
  private readonly aiService = inject(AiService);

  protected readonly behaviours = LEAD_BEHAVIOURS;
  protected readonly stages = signal<CrmMasterRow[]>([]);
  protected readonly customers = signal<Customer[]>([]);
  protected readonly divisionsForFilter = signal<CustomerDivision[]>([]);

  protected readonly searchTerm = signal('');
  protected readonly stageId = signal('');
  protected readonly behaviour = signal<LeadBehaviour | ''>('');
  protected readonly customerId = signal('');
  protected readonly divisionId = signal('');
  protected readonly openOnly = signal(false);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<Opportunity[]>([]);
  protected readonly total = signal(0);

  private static readonly BASE_COLUMNS: DataTableColumn[] = [
    { key: 'opportunityNumber', label: 'Number' },
    { key: 'opportunityName', label: 'Opportunity', sortable: true },
    { key: 'customerName', label: 'Customer' },
    { key: 'stageName', label: 'Stage' },
    { key: 'expectedValue', label: 'Value', sortable: true },
    { key: 'probabilityPercent', label: 'Prob.' },
    { key: 'weighted', label: 'Weighted' },
    { key: 'expectedClosingDate', label: 'Closing', sortable: true },
  ];

  /**
   * "Prob." is the salesperson's own figure; "AI Win" is the model's. They are
   * deliberately separate columns — overwriting a human's forecast with a
   * prediction would hide the disagreement that makes the prediction useful.
   */
  private static readonly AI_COLUMNS: DataTableColumn[] = [
    { key: 'aiWinProbability', label: 'AI Win' },
    { key: 'aiRisk', label: 'Risk' },
  ];

  protected readonly canViewAi = computed(() => this.permissions.has(PERMISSIONS.AI_VIEW));

  protected readonly columns = computed<DataTableColumn[]>(() =>
    this.canViewAi()
      ? [...OpportunityListComponent.BASE_COLUMNS, ...OpportunityListComponent.AI_COLUMNS]
      : OpportunityListComponent.BASE_COLUMNS,
  );

  /** Predictions for the rows currently on screen, keyed by opportunity id. */
  protected readonly predictions = signal<Record<string, AiPrediction>>({});

  protected predictionFor(opportunityId: string): AiPrediction | undefined {
    return this.predictions()[opportunityId];
  }

  /** Separate request, allowed to fail — scoring must never break the pipeline list. */
  private loadPredictions(rows: Opportunity[]): void {
    this.predictions.set({});
    if (!this.canViewAi() || rows.length === 0) return;
    this.aiService.predictions('OPPORTUNITY', rows.map((r) => r.id)).subscribe({
      next: (res) => {
        if (res.success) this.predictions.set(res.data);
      },
      error: () => {
        // Cells fall back to "—"; the list itself is unaffected.
      },
    });
  }

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    this.masterService
      .list('lead-stages', { pageSize: 100, isActive: true, sortBy: 'sortOrder', sortDir: 'asc' })
      .subscribe({
        next: (res) => { if (res.success) this.stages.set(res.data.items); },
        error: () => undefined,
      });
    this.customerService.list({ pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.customers.set(res.data.items); },
      error: () => undefined,
    });
    this.load();
  }

  protected onCustomerFilterChanged(): void {
    this.divisionId.set('');
    const customerId = this.customerId();
    if (!customerId) {
      this.divisionsForFilter.set([]);
    } else {
      this.divisionService.list({ customerId, isActive: true, pageSize: 200 }).subscribe({
        next: (res) => { if (res.success) this.divisionsForFilter.set(res.data.items); },
        error: () => undefined,
      });
    }
    this.onFilterChange();
  }

  /** Recomputed here for display only; the server owns the stored figure. */
  protected weighted(row: Opportunity): string {
    return ((Number(row.expectedValue) * Number(row.probabilityPercent)) / 100).toFixed(2);
  }

  protected behaviourClass(behaviour: string | null | undefined): string {
    return (
      {
        OPEN: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
        QUALIFIED: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
        CONVERTED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
        LOST: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
      }[behaviour ?? ''] ?? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
    );
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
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

  protected onRowClick(row: Opportunity): void {
    void this.router.navigate(['/crm/opportunities', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/crm/opportunities', 'new']);
  }

  protected toBoard(): void {
    void this.router.navigate(['/crm/pipeline']);
  }

  private load(): void {
    this.loading.set(true);
    this.opportunityService
      .list({
        search: this.searchTerm() || undefined,
        stageId: this.stageId() || undefined,
        behaviour: this.behaviour() || undefined,
        customerId: this.customerId() || undefined,
        divisionId: this.divisionId() || undefined,
        openOnly: this.openOnly() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'opportunityName' | 'expectedValue' | 'expectedClosingDate' | 'createdAt',
        sortDir: this.sortDir(),
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.rows.set(res.data.items);
            this.total.set(res.data.total);
            this.loadPredictions(res.data.items);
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
