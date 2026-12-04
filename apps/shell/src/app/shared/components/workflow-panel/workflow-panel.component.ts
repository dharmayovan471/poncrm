import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../../core/api/api.service';

interface Step {
  key: string;
  label: string;
  hint: string;
  count: number;
  amount?: number;
  route: string;
  queryParams?: Record<string, string>;
}

interface Action {
  key: string;
  tone: 'danger' | 'warning' | 'info';
  text: string;
  count: number;
  amount?: number;
  route: string;
  queryParams?: Record<string, string>;
}

interface Workflow {
  module: string;
  steps: Step[];
  actions: Action[];
}

/**
 * Top of every module dashboard: what needs doing today, and the module's
 * flow from start to end with how many documents wait at each step. Every
 * line and step opens the screen where the work is done.
 */
@Component({
  selector: 'app-workflow-panel',
  imports: [MatIconModule, RouterLink],
  template: `
    @if (data(); as d) {
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div class="theme-card bg-white p-4 xl:col-span-1 dark:bg-gray-900">
          <h2 class="mb-2 flex items-center gap-2 text-sm font-semibold"><mat-icon class="text-[20px]">checklist</mat-icon> Needs action today</h2>
          @if (d.actions.length === 0) {
            <p class="flex items-center gap-2 py-3 text-sm text-green-700"><mat-icon>task_alt</mat-icon> All clear. Nothing is waiting.</p>
          } @else {
            <ul class="flex flex-col gap-1">
              @for (a of d.actions; track a.key) {
                <li>
                  <a [routerLink]="a.route" [queryParams]="a.queryParams ?? null" class="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
                    <span class="flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white"
                          [class.bg-red-600]="a.tone === 'danger'" [class.bg-amber-500]="a.tone === 'warning'" [class.bg-slate-500]="a.tone === 'info'">{{ a.count }}</span>
                    <span class="flex-1">{{ a.text }}@if (a.amount) { <strong class="ml-1 tabular-nums">· {{ money(a.amount) }}</strong> }</span>
                    <mat-icon class="text-[18px] text-gray-400">chevron_right</mat-icon>
                  </a>
                </li>
              }
            </ul>
          }
        </div>

        <div class="theme-card bg-white p-4 xl:col-span-2 dark:bg-gray-900">
          <h2 class="mb-3 flex items-center gap-2 text-sm font-semibold"><mat-icon class="text-[20px]">route</mat-icon> {{ title }}</h2>
          <ol class="flex flex-wrap items-stretch gap-2">
            @for (s of d.steps; track s.key; let i = $index; let last = $last) {
              <li class="flex items-center gap-2">
                <a [routerLink]="s.route" [queryParams]="s.queryParams ?? null"
                   class="flex min-w-32 flex-col rounded-lg border border-gray-200 px-3 py-2 hover:border-[var(--app-accent)] hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800">
                  <span class="flex items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
                    @if (numbered) { <span class="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--app-accent)] text-[10px] font-bold text-white">{{ i + 1 }}</span> }
                    {{ s.label }}
                  </span>
                  @if (s.amount !== undefined && s.amount !== null && s.count === 0 && s.key === 'stock') {
                    <span class="mt-1 text-lg font-bold tabular-nums">{{ money(s.amount) }}</span>
                  } @else {
                    <span class="mt-1 text-2xl font-bold tabular-nums" [class.text-gray-300]="s.count === 0">{{ s.count }}</span>
                    @if (s.amount) { <span class="text-xs font-medium tabular-nums text-gray-700 dark:text-gray-300">{{ money(s.amount) }}</span> }
                  }
                  <span class="text-[11px] text-gray-500">{{ s.hint }}</span>
                </a>
                @if (!last && numbered) { <mat-icon class="hidden text-gray-300 sm:inline">arrow_forward</mat-icon> }
              </li>
            }
          </ol>
        </div>
      </div>
    }
  `,
})
export class WorkflowPanelComponent implements OnInit {
  /** PURCHASE, SALES, INVENTORY or HRMS. */
  @Input({ required: true }) module!: string;
  @Input() title = 'Steps: start to end';
  /** Number the steps and draw arrows (a real sequence); off for a set of independent counts. */
  @Input() numbered = true;

  private readonly api = inject(ApiService);
  protected readonly data = signal<Workflow | null>(null);

  ngOnInit(): void {
    // Decoration on top of the dashboard: if it fails, the dashboard below still works.
    this.api.get<Workflow>(`/workflow/${this.module.toLowerCase()}`).subscribe({
      next: (res) => res.success && this.data.set(res.data),
      error: () => undefined,
    });
  }

  protected money(v: number): string {
    const abs = Math.abs(v);
    if (abs >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `₹${(v / 1e5).toFixed(2)} L`;
    return `₹${Math.round(v).toLocaleString('en-IN')}`;
  }
}
