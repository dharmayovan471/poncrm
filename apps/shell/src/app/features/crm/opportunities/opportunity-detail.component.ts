import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, Router } from '@angular/router';

import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { AiIntelligenceCardComponent } from '../../ai/shared/ai-intelligence-card.component';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { CrmMasterRow } from '../models/crm-master.models';
import type { OpportunityDetail } from '../models/opportunity.models';
import { CrmMasterService } from '../services/crm-master.service';
import { OpportunityService } from '../services/opportunity.service';
import { lostReasonDialog } from '../pipeline/lost-reason-dialog.component';
import { ProductsTabComponent } from '../product-requirements/products-tab.component';
import { FollowUpsTabComponent } from '../../leads/lead-detail/tabs/follow-ups-tab.component';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-opportunity-detail',
  imports: [
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    BreadcrumbComponent,
    ProductsTabComponent,
    FollowUpsTabComponent,
    AiIntelligenceCardComponent,
  ],
  templateUrl: './opportunity-detail.component.html',
})
export class OpportunityDetailComponent {
  private readonly opportunityService = inject(OpportunityService);
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  private readonly permissions = inject(PermissionService);

  protected readonly id = this.route.snapshot.paramMap.get('id') ?? '';

  /** Hidden outright for users without AI access, rather than shown empty. */
  protected readonly canViewAi = computed(() => this.permissions.has(PERMISSIONS.AI_VIEW));

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly deal = signal<OpportunityDetail | null>(null);
  protected readonly stages = signal<CrmMasterRow[]>([]);
  protected readonly lostReasons = signal<CrmMasterRow[]>([]);

  /** A closed deal is read-only — reopening would rewrite reported figures. */
  protected readonly isClosed = computed(() => {
    const b = this.deal()?.stageBehaviour;
    return b === 'CONVERTED' || b === 'LOST';
  });

  protected readonly weightedValue = computed(() => {
    const d = this.deal();
    if (!d) return '0.00';
    return ((Number(d.expectedValue) * Number(d.probabilityPercent)) / 100).toFixed(2);
  });

  /** Stages this deal can move to: everything except where it already is. */
  protected readonly moveTargets = computed(() => {
    const current = this.deal()?.stageId;
    return this.stages().filter((s) => s.id !== current);
  });

  protected readonly ownerName = computed(() => {
    const d = this.deal();
    const name = [d?.ownerFirstName, d?.ownerLastName].filter((p) => !!p).join(' ');
    return name || 'Unassigned';
  });

  constructor() {
    const active = { pageSize: 100, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    this.masterService.list('lead-stages', active).subscribe({
      next: (res) => { if (res.success) this.stages.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('lost-reasons', active).subscribe({
      next: (res) => { if (res.success) this.lostReasons.set(res.data.items); },
      error: () => undefined,
    });
    this.load();
  }

  protected back(): void {
    void this.router.navigate(['/crm/pipeline']);
  }

  protected edit(): void {
    void this.router.navigate(['/crm/opportunities', this.id, 'edit']);
  }

  private load(): void {
    this.state.set('loading');
    this.opportunityService.get(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.deal.set(res.data);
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

  protected moveTo(stage: CrmMasterRow): void {
    const deal = this.deal();
    if (!deal) return;

    // Losing needs a reason, so ask before sending rather than after failing.
    if (stage.behaviour === 'LOST') {
      const reasons = this.lostReasons();
      if (reasons.length === 0) {
        this.toast.error('No lost reasons are configured. Add one under CRM Setup first.');
        return;
      }
      lostReasonDialog(this.dialog, { opportunityName: deal.opportunityName, reasons }).subscribe((result) => {
        if (result) this.submitMove(stage, result);
      });
      return;
    }

    if (stage.behaviour === 'CONVERTED') {
      confirmDialog(this.dialog, {
        title: 'Close as won',
        message: `Close ${deal.opportunityName} as won at ${deal.expectedValue}? It can no longer be moved between stages afterwards.`,
        confirmLabel: 'Mark won',
      }).subscribe((confirmed) => {
        if (confirmed) this.submitMove(stage, {});
      });
      return;
    }

    this.submitMove(stage, {});
  }

  private submitMove(stage: CrmMasterRow, extra: { lostReasonId?: string; comments?: string }): void {
    this.busy.set(true);
    this.opportunityService.moveStage(this.id, { stageId: stage.id, ...extra }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.deal.set(res.data);
          this.toast.success(`Moved to ${stage.name}.`);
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

  protected remove(): void {
    const deal = this.deal();
    if (!deal) return;
    confirmDialog(this.dialog, {
      title: 'Delete opportunity',
      message: `Delete ${deal.opportunityName} (${deal.opportunityNumber})?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.opportunityService.delete(this.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Opportunity deleted.');
            this.back();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
