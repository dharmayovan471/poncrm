import { Component, computed, input } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';

import type { AiPrediction } from '../models/ai.models';

/**
 * One prediction rendered as a compact table cell, for the AI columns on the
 * lead and opportunity lists.
 *
 * A row with no prediction shows an em dash, never a zero: "not scored yet" and
 * "scored zero" mean completely different things to someone sorting a pipeline,
 * and most rows are unscored until they have been opened at least once.
 */
@Component({
  selector: 'app-ai-score-cell',
  imports: [MatTooltipModule],
  template: `
    @if (prediction(); as p) {
      @switch (display()) {
        @case ('score') {
          <span
            class="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
            [class]="chip()"
            [matTooltip]="tooltip()"
          >
            {{ p.score }}
          </span>
        }
        @case ('probability') {
          <span class="text-xs tabular-nums" [matTooltip]="tooltip()">{{ p.probability }}%</span>
        }
        @case ('risk') {
          <span class="rounded-full px-2 py-0.5 text-[11px] font-medium" [class]="riskChip()" [matTooltip]="tooltip()">
            {{ p.riskLevel }}
          </span>
        }
      }
    } @else {
      <span class="text-xs text-gray-400" matTooltip="Not scored yet — open the record to score it">—</span>
    }
  `,
})
export class AiScoreCellComponent {
  readonly prediction = input<AiPrediction | undefined>();
  readonly display = input<'score' | 'probability' | 'risk'>('score');

  /** Always names the layer behind the number, the same as the detail card does. */
  readonly tooltip = computed(() => {
    const p = this.prediction();
    if (!p) return '';
    const origin = p.source === 'MODEL' ? `trained model v${p.modelVersion}` : 'rules engine';
    return `${p.score}/100 · ${p.probability}% · ${p.confidence}% confidence · ${origin}`;
  });

  readonly chip = computed(() => {
    const score = this.prediction()?.score ?? 0;
    if (score >= 80) return 'bg-emerald-100 text-emerald-800';
    if (score >= 60) return 'bg-amber-100 text-amber-800';
    if (score >= 30) return 'bg-orange-100 text-orange-800';
    return 'bg-slate-100 text-slate-700';
  });

  readonly riskChip = computed(() => {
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
