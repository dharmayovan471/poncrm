import { DatePipe, DecimalPipe, UpperCasePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';

import { extractApiError } from '../../../core/api/api-error.util';
import { BrandLoaderComponent } from '../../../shared/components/brand-loader/brand-loader.component';
import type { AiEntityType, AiPrediction } from '../models/ai.models';
import { AiService } from '../services/ai.service';

/**
 * The score/probability/confidence/risk card shown on lead and opportunity
 * detail. One component, two hosts.
 *
 * Every state is stated plainly rather than dressed up: which layer produced
 * the number (rules engine or trained model), how confident it is, and what it
 * is based on. When the tenant has no history the card says so instead of
 * inventing a figure — a made-up score is worse than no score, because someone
 * will act on it.
 */
@Component({
  selector: 'app-ai-intelligence-card',
  imports: [DatePipe, DecimalPipe, UpperCasePipe, MatButtonModule, MatIconModule, MatTooltipModule, BrandLoaderComponent],
  template: `
    <section class="theme-card p-5">
      <header class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2">
          <mat-icon class="text-[color:var(--app-accent)]">auto_awesome</mat-icon>
          <div>
            <h3 class="text-base font-semibold leading-tight">AI Intelligence</h3>
            <p class="text-xs text-[color:var(--color-on-surface-variant)]">
              {{ entityType() === 'LEAD' ? 'Conversion outlook' : 'Win outlook' }}
            </p>
          </div>
        </div>

        <button
          mat-icon-button
          type="button"
          [disabled]="loading()"
          matTooltip="Recalculate now"
          aria-label="Recalculate prediction"
          (click)="rescore()"
        >
          <mat-icon>refresh</mat-icon>
        </button>
      </header>

      @if (loading()) {
        <div class="flex justify-center py-8"><app-brand-loader /></div>
      } @else if (error()) {
        <!-- A failed prediction must never look like a bad prediction. -->
        <p class="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          Scoring is unavailable right now. The rest of this record is unaffected.
          <span class="block text-xs opacity-75">{{ error() }}</span>
        </p>
      } @else if (closed()) {
        <p class="mt-4 rounded-md border border-dashed p-4 text-sm text-[color:var(--color-on-surface-variant)]">
          This record is closed — its outcome is already known, so there is nothing left to predict.
        </p>
      } @else if (!prediction()) {
        <p class="mt-4 rounded-md border border-dashed p-4 text-sm text-[color:var(--color-on-surface-variant)]">
          AI scoring is switched off for this workspace.
        </p>
      } @else {
        @let p = prediction()!;

        <div class="mt-4 flex items-end gap-4">
          <div>
            <div class="text-4xl font-semibold leading-none" [class]="scoreColour()">{{ p.score }}</div>
            <div class="mt-1 text-xs uppercase tracking-wide text-[color:var(--color-on-surface-variant)]">Score / 100</div>
          </div>
          <div class="flex-1">
            <div class="h-2 w-full overflow-hidden rounded-full bg-[color:var(--color-surface-variant)]">
              <div class="h-full rounded-full transition-all duration-700" [class]="barColour()" [style.width.%]="p.score"></div>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span class="rounded-full px-2 py-0.5 font-medium" [class]="bandChip()">{{ p.band | uppercase }}</span>
              <span class="text-[color:var(--color-on-surface-variant)]">
                {{ p.probability }}% {{ entityType() === 'LEAD' ? 'to convert' : 'to win' }}
              </span>
              @if (entityType() === 'OPPORTUNITY') {
                <span class="rounded-full px-2 py-0.5 font-medium" [class]="riskChip()" [matTooltip]="riskHint()">{{ riskLabel() }}</span>
              }
            </div>
          </div>
        </div>

        <!-- Provenance. Nobody should have to guess whether this came from a
             trained model or the rules engine. -->
        <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[color:var(--color-on-surface-variant)]">
          <span class="inline-flex items-center gap-1">
            <mat-icon class="!h-4 !w-4 !text-base">{{ p.source === 'MODEL' ? 'model_training' : 'rule' }}</mat-icon>
            {{ p.source === 'MODEL' ? 'Trained model v' + p.modelVersion : 'Rules engine' }}
          </span>
          <span
            matTooltip="How much of this record's data was available to score it. Low confidence means fields are missing, not that the outcome is uncertain."
            class="inline-flex items-center gap-1"
          >
            <mat-icon class="!h-4 !w-4 !text-base">insights</mat-icon>
            {{ p.confidence | number: '1.0-0' }}% confidence
          </span>
          <span>Updated {{ p.computedAt | date: 'medium' }}</span>
        </div>

        @if (p.confidence < 40) {
          <p class="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-700">
            Confidence is low because most fields on this record are empty. Filling in value, source and follow-ups will sharpen the score.
          </p>
        }

        <div class="mt-5 rounded-lg border border-[color:var(--app-card-border)] p-3">
          <div class="flex items-start gap-2">
            <mat-icon class="!h-5 !w-5 !text-xl text-[color:var(--app-accent)]">bolt</mat-icon>
            <div>
              <div class="text-sm font-medium">{{ p.recommendedAction }}</div>
              <div class="text-xs text-[color:var(--color-on-surface-variant)]">{{ p.recommendedReason }}</div>
            </div>
          </div>
        </div>

        @if (p.factors.length) {
          <h4 class="mt-5 text-xs font-semibold uppercase tracking-wide text-[color:var(--color-on-surface-variant)]">Why this score</h4>
          <ul class="mt-2 space-y-1.5">
            @for (f of p.factors; track f.label) {
              <li class="flex items-start gap-2 text-sm">
                <mat-icon
                  class="!h-4 !w-4 !text-base"
                  [class.text-emerald-600]="f.direction === 'POSITIVE'"
                  [class.text-rose-600]="f.direction === 'NEGATIVE'"
                >
                  {{ f.direction === 'POSITIVE' ? 'trending_up' : 'trending_down' }}
                </mat-icon>
                <span class="flex-1">
                  {{ f.label }}
                  @if (f.detail) {
                    <span class="text-[color:var(--color-on-surface-variant)]">— {{ f.detail }}</span>
                  }
                </span>
              </li>
            }
          </ul>
        }

        <!-- Feedback is what makes a future retrain possible; without recorded
             verdicts there is no ground truth beyond won/lost. -->
        <footer class="mt-5 flex items-center gap-2 border-t border-[color:var(--app-card-border)] pt-3">
          <span class="text-xs text-[color:var(--color-on-surface-variant)]">Was this useful?</span>
          @if (feedbackSent()) {
            <span class="text-xs font-medium text-emerald-700">Thanks — recorded.</span>
          } @else {
            <button mat-button type="button" class="btn-sm" (click)="sendFeedback('CORRECT')">
              <mat-icon>thumb_up</mat-icon> Yes
            </button>
            <button mat-button type="button" class="btn-sm" (click)="sendFeedback('INCORRECT')">
              <mat-icon>thumb_down</mat-icon> No
            </button>
          }
        </footer>
      }
    </section>
  `,
})
export class AiIntelligenceCardComponent {
  private readonly ai = inject(AiService);

  readonly entityType = input.required<AiEntityType>();
  readonly entityId = input.required<string>();
  /**
   * Set by the host when the record is already won/lost/converted. The server
   * declines to score those, and without this the card would blame the absence
   * on the workspace's settings instead of explaining it.
   */
  readonly closed = input(false);

  readonly prediction = signal<AiPrediction | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly feedbackSent = signal(false);

  constructor() {
    // Re-fetch whenever the host navigates to a different record.
    effect(() => {
      const id = this.entityId();
      const type = this.entityType();
      if (!id) return;
      this.feedbackSent.set(false);
      this.load(type, id);
    });
  }

  private load(type: AiEntityType, id: string): void {
    this.loading.set(true);
    this.error.set(null);
    const request$ = type === 'LEAD' ? this.ai.leadPrediction(id) : this.ai.opportunityPrediction(id);
    request$.subscribe({
      next: (res) => {
        this.prediction.set(res.success ? (res.data ?? null) : null);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractApiError(err).message);
        this.loading.set(false);
      },
    });
  }

  rescore(): void {
    const type = this.entityType();
    const id = this.entityId();
    this.loading.set(true);
    this.error.set(null);
    const request$ = type === 'LEAD' ? this.ai.rescoreLead(id) : this.ai.rescoreOpportunity(id);
    request$.subscribe({
      next: (res) => {
        this.prediction.set(res.success ? (res.data ?? null) : null);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractApiError(err).message);
        this.loading.set(false);
      },
    });
  }

  sendFeedback(verdict: 'CORRECT' | 'INCORRECT'): void {
    this.feedbackSent.set(true);
    this.ai.feedback(this.entityType(), this.entityId(), verdict).subscribe({
      // Feedback is a nicety; a failure here must not disturb the record.
      error: () => this.feedbackSent.set(false),
    });
  }

  private readonly scoreValue = computed(() => this.prediction()?.score ?? 0);

  scoreColour = computed(() => {
    const s = this.scoreValue();
    if (s >= 80) return 'text-emerald-600';
    if (s >= 60) return 'text-amber-600';
    if (s >= 30) return 'text-orange-600';
    return 'text-slate-500';
  });

  barColour = computed(() => {
    const s = this.scoreValue();
    if (s >= 80) return 'bg-emerald-500';
    if (s >= 60) return 'bg-amber-500';
    if (s >= 30) return 'bg-orange-400';
    return 'bg-slate-400';
  });

  bandChip = computed(() => {
    const s = this.scoreValue();
    if (s >= 80) return 'bg-emerald-100 text-emerald-800';
    if (s >= 60) return 'bg-amber-100 text-amber-800';
    if (s >= 30) return 'bg-orange-100 text-orange-800';
    return 'bg-slate-100 text-slate-700';
  });

  /** "UNKNOWN RISK" reads as a category of risk; "RISK UNKNOWN" reads as what it is — an absence of evidence. */
  riskLabel = computed(() => {
    const level = this.prediction()?.riskLevel;
    return level === 'UNKNOWN' ? 'RISK UNKNOWN' : `${level} RISK`;
  });

  riskHint = computed(() =>
    this.prediction()?.riskLevel === 'UNKNOWN'
      ? 'Not enough recorded activity to judge whether this deal is in trouble — this is not a clean bill of health.'
      : 'Based on stage movement, the closing date and predicted win probability.',
  );

  riskChip = computed(() => {
    switch (this.prediction()?.riskLevel) {
      case 'UNKNOWN':
        return 'bg-slate-100 text-slate-700';
      case 'CRITICAL':
        return 'bg-rose-100 text-rose-800';
      case 'HIGH':
        return 'bg-orange-100 text-orange-800';
      case 'MEDIUM':
        return 'bg-amber-100 text-amber-800';
      default:
        return 'bg-emerald-100 text-emerald-800';
    }
  });
}
