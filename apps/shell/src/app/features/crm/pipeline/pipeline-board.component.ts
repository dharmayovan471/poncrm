import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { lostReasonDialog } from './lost-reason-dialog.component';
import type { CrmMasterRow } from '../models/crm-master.models';
import type { Opportunity, PipelineColumn, PipelineMetrics } from '../models/opportunity.models';
import { CrmMasterService } from '../services/crm-master.service';
import { OpportunityService } from '../services/opportunity.service';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-pipeline-board',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './pipeline-board.component.html',
  styleUrl: './pipeline-board.component.scss',
})
export class PipelineBoardComponent {
  private readonly opportunityService = inject(OpportunityService);
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly columns = signal<PipelineColumn[]>([]);
  protected readonly metrics = signal<PipelineMetrics | null>(null);
  protected readonly lostReasons = signal<CrmMasterRow[]>([]);

  /** The card being dragged, and the column currently under the pointer. */
  protected readonly draggingId = signal<string | null>(null);
  protected readonly dragOverStageId = signal<string | null>(null);
  protected readonly moving = signal(false);

  protected readonly totalDeals = computed(() => this.columns().reduce((sum, c) => sum + c.totalCount, 0));

  constructor() {
    this.masterService.list('lost-reasons', { pageSize: 100, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.lostReasons.set(res.data.items); },
      error: () => undefined,
    });
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.opportunityService.board({ limitPerStage: 50 }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.columns.set(res.data.columns);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });

    this.opportunityService.metrics({}).subscribe({
      next: (res) => { if (res.success) this.metrics.set(res.data); },
      error: () => undefined,
    });
  }

  protected ownerName(deal: Opportunity): string {
    const name = [deal.ownerFirstName, deal.ownerLastName].filter((p) => !!p).join(' ');
    return name || 'Unassigned';
  }

  /** Initials for the card's owner chip. */
  protected ownerInitials(deal: Opportunity): string {
    const first = deal.ownerFirstName?.[0] ?? '';
    const last = deal.ownerLastName?.[0] ?? '';
    return (first + last).toUpperCase() || '—';
  }

  protected weighted(deal: Opportunity): string {
    return ((Number(deal.expectedValue) * Number(deal.probabilityPercent)) / 100).toFixed(2);
  }

  protected createDeal(): void {
    void this.router.navigate(['/crm/opportunities', 'new']);
  }

  protected openDeal(deal: Opportunity): void {
    void this.router.navigate(['/crm/opportunities', deal.id]);
  }

  /* ---------------- Drag and drop ---------------- */

  protected onDragStart(deal: Opportunity, event: DragEvent): void {
    this.draggingId.set(deal.id);
    // Required for Firefox to start a drag at all.
    event.dataTransfer?.setData('text/plain', deal.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  protected onDragEnd(): void {
    this.draggingId.set(null);
    this.dragOverStageId.set(null);
  }

  protected onDragOver(stageId: string, event: DragEvent): void {
    // Without preventDefault the browser refuses the drop entirely.
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.dragOverStageId.set(stageId);
  }

  protected onDragLeave(stageId: string): void {
    if (this.dragOverStageId() === stageId) this.dragOverStageId.set(null);
  }

  protected onDrop(column: PipelineColumn, event: DragEvent): void {
    event.preventDefault();
    const dealId = this.draggingId() ?? event.dataTransfer?.getData('text/plain');
    this.onDragEnd();
    if (!dealId) return;

    const deal = this.columns().flatMap((c) => c.deals).find((d) => d.id === dealId);
    if (!deal || deal.stageId === column.stage.id) return;

    // Closed deals are refused server-side too; catching it here avoids a
    // pointless round trip and an error toast for an obviously invalid move.
    if (deal.stageBehaviour === 'CONVERTED' || deal.stageBehaviour === 'LOST') {
      this.toast.error('That opportunity is already closed and cannot be moved.');
      return;
    }

    // Losing needs a reason, so ask before sending rather than after failing.
    if (column.stage.behaviour === 'LOST') {
      this.promptForLostReason(deal, column);
      return;
    }

    this.move(deal, column.stage.id, {});
  }

  private promptForLostReason(deal: Opportunity, column: PipelineColumn): void {
    const reasons = this.lostReasons();
    if (reasons.length === 0) {
      this.toast.error('No lost reasons are configured. Add one under CRM Setup first.');
      return;
    }

    lostReasonDialog(this.dialog, { opportunityName: deal.opportunityName, reasons }).subscribe((result) => {
      if (!result) return;
      this.move(deal, column.stage.id, result);
    });
  }

  private move(deal: Opportunity, stageId: string, extra: { lostReasonId?: string; comments?: string }): void {
    this.moving.set(true);
    this.opportunityService.moveStage(deal.id, { stageId, ...extra }).subscribe({
      next: (res) => {
        this.moving.set(false);
        if (res.success) {
          this.toast.success(`${deal.opportunityName} moved to ${res.data.stageName}.`);
          // Reload rather than patching locally: the move changes column
          // totals, weighted value and the metrics strip, all computed server-side.
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.moving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
