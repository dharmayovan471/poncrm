import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { BrandLoaderComponent } from '../../../shared/components/brand-loader/brand-loader.component';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { AiModelType, AiModelsView, AiSettings, AiTrainingRun } from '../models/ai.models';
import { AiService } from '../services/ai.service';

/**
 * AI settings and model management.
 *
 * The model table shows every training attempt, including the refusals. A run
 * that declined to activate a model is as informative as one that succeeded —
 * it is the answer to "why is this still using the rules engine?" — so it is
 * shown rather than hidden.
 */
@Component({
  selector: 'app-ai-settings',
  imports: [
    DatePipe,
    DecimalPipe,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatSlideToggleModule,
    MatTooltipModule,
    BreadcrumbComponent,
    BrandLoaderComponent,
  ],
  templateUrl: './ai-settings.component.html',
})
export class AiSettingsComponent {
  private readonly ai = inject(AiService);
  private readonly permissions = inject(PermissionService);

  readonly settings = signal<AiSettings | null>(null);
  readonly models = signal<AiModelsView | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly trainingType = signal<AiModelType | null>(null);

  readonly canManage = computed(() => this.permissions.has(PERMISSIONS.AI_SETTINGS_MANAGE));
  readonly canTrain = computed(() => this.permissions.has(PERMISSIONS.AI_MODEL_TRAIN));

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.ai.settings().subscribe({
      next: (res) => {
        if (res.success) this.settings.set(res.data);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractApiError(err).message);
        this.loading.set(false);
      },
    });
    this.ai.models().subscribe({
      next: (res) => { if (res.success) this.models.set(res.data); },
      error: () => this.models.set({ versions: [], runs: [] }),
    });
  }

  save(): void {
    const current = this.settings();
    if (!current || !this.canManage()) return;

    this.saving.set(true);
    this.error.set(null);
    this.notice.set(null);
    this.ai
      .updateSettings({
        aiEnabled: current.aiEnabled,
        predictiveEnabled: current.predictiveEnabled,
        confidenceThreshold: Number(current.confidenceThreshold),
        refreshFrequencyHours: Number(current.refreshFrequencyHours),
        scoreBands: {
          cold: Number(current.scoreBands.cold),
          warm: Number(current.scoreBands.warm),
          hot: Number(current.scoreBands.hot),
        },
      })
      .subscribe({
        next: (res) => {
          if (res.success) this.settings.set(res.data);
          this.notice.set('Settings saved.');
          this.saving.set(false);
        },
        error: (err: unknown) => {
          this.error.set(extractApiError(err).message);
          this.saving.set(false);
        },
      });
  }

  train(modelType: AiModelType): void {
    if (!this.canTrain()) return;
    this.trainingType.set(modelType);
    this.error.set(null);
    this.notice.set(null);

    this.ai.train(modelType).subscribe({
      next: (res) => {
        // A refusal is a normal, informative outcome — report it as such
        // rather than as an error.
        if (res.success) this.notice.set(res.data.message);
        this.trainingType.set(null);
        this.ai.models().subscribe({ next: (m) => { if (m.success) this.models.set(m.data); } });
      },
      error: (err: unknown) => {
        this.error.set(extractApiError(err).message);
        this.trainingType.set(null);
      },
    });
  }

  readonly backfilling = signal(false);
  readonly backfillProgress = signal<string | null>(null);

  /**
   * Scores everything that has never been scored.
   *
   * The endpoint is bounded per call, so this loops and reports progress rather
   * than firing one request that would sit open across thousands of records.
   * Each pass reports what is left, and the loop stops when a pass makes no
   * further progress — otherwise a record that cannot be scored (for any
   * reason) would spin here forever.
   */
  scoreEverything(): void {
    if (!this.canManage() || this.backfilling()) return;
    this.backfilling.set(true);
    this.error.set(null);
    this.notice.set(null);

    const totals = { LEAD: 0, OPPORTUNITY: 0 };

    const runPass = (entityType: 'LEAD' | 'OPPORTUNITY', onDone: () => void): void => {
      this.ai.backfill(entityType, 250).subscribe({
        next: (res) => {
          if (!res.success) { onDone(); return; }
          totals[entityType] += res.data.scored;
          this.backfillProgress.set(
            `Scored ${totals.LEAD} leads and ${totals.OPPORTUNITY} deals… ${res.data.remaining} to go.`,
          );
          // Stop if there is nothing left, or if this pass achieved nothing.
          if (res.data.remaining > 0 && res.data.scored > 0) runPass(entityType, onDone);
          else onDone();
        },
        error: (err: unknown) => {
          this.error.set(extractApiError(err).message);
          onDone();
        },
      });
    };

    runPass('LEAD', () => {
      runPass('OPPORTUNITY', () => {
        this.backfilling.set(false);
        this.backfillProgress.set(null);
        this.notice.set(
          `Catch-up complete — scored ${totals.LEAD} leads and ${totals.OPPORTUNITY} deals. The AI dashboard is now up to date.`,
        );
      });
    });
  }

  modelLabel(type: string): string {
    return type === 'LEAD_CONVERSION' ? 'Lead conversion' : 'Opportunity win';
  }

  gateChip(gate: AiTrainingRun['gateResult']): string {
    switch (gate) {
      case 'PASSED':
        return 'bg-emerald-100 text-emerald-800';
      case 'INSUFFICIENT_DATA':
        return 'bg-slate-100 text-slate-700';
      default:
        return 'bg-amber-100 text-amber-800';
    }
  }

  gateLabel(gate: AiTrainingRun['gateResult']): string {
    return (
      {
        PASSED: 'Activated',
        INSUFFICIENT_DATA: 'Not enough data',
        BELOW_QUALITY_BAR: 'Rejected — too weak',
        SUSPECTED_LEAKAGE: 'Rejected — unreliable',
      } as Record<string, string>
    )[gate] ?? gate;
  }

  statusChip(status: string): string {
    switch (status) {
      case 'ACTIVE':
        return 'bg-emerald-100 text-emerald-800';
      case 'FAILED':
        return 'bg-rose-100 text-rose-800';
      default:
        return 'bg-slate-100 text-slate-700';
    }
  }

  pct(value: number | null): string {
    return value === null ? '—' : `${Math.round(value * 100)}%`;
  }
}
