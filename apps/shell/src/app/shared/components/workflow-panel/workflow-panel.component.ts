import { Component, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../../core/api/api.service';

export interface WorkflowStep {
  key: string;
  label: string;
  hint: string;
  count: number;
  amount?: number;
  route: string;
  queryParams?: Record<string, string>;
}

export interface WorkflowAction {
  key: string;
  tone: 'danger' | 'warning' | 'info';
  text: string;
  count: number;
  amount?: number;
  route: string;
  queryParams?: Record<string, string>;
}

export interface WorkflowKpi {
  key: string;
  label: string;
  value: number;
  money: boolean;
  hint: string;
  tone?: 'danger' | 'warning' | 'good';
  route: string;
  queryParams?: Record<string, string>;
}

export interface SetupStep {
  key: string;
  label: string;
  hint: string;
  count: number;
  done: boolean;
  route: string;
  queryParams?: Record<string, string>;
}

export interface Workflow {
  module: string;
  steps: WorkflowStep[];
  actions: WorkflowAction[];
  kpis: WorkflowKpi[];
  setup: SetupStep[];
  hasActivity: boolean;
}

/** ₹ in Indian style: 12,500 · 1.25 L · 2.10 Cr. */
export function compactRupees(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `₹${(v / 1e5).toFixed(2)} L`;
  return `₹${Math.round(v).toLocaleString('en-IN')}`;
}

/**
 * Top of every module dashboard, in the order a person thinks:
 * the four numbers that matter, what needs doing today, and where every
 * document stands from start to end. Before the module has any activity it
 * shows a short "getting started" checklist instead of a wall of zeros.
 */
@Component({
  selector: 'app-workflow-panel',
  imports: [MatIconModule, RouterLink],
  template: `
    @if (data(); as d) {
      <div class="flex flex-col gap-4">
        <!-- The numbers that matter -->
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          @for (k of d.kpis; track k.key) {
            <a [routerLink]="k.route" [queryParams]="k.queryParams ?? null"
               class="theme-card group flex flex-col gap-1 border-l-4 bg-white p-4 transition hover:shadow-md dark:bg-gray-900"
               [style.border-left-color]="kpiColor(k)">
              <span class="text-xs font-medium text-gray-500 dark:text-gray-400">{{ k.label }}</span>
              <span class="text-2xl font-bold tabular-nums leading-tight" [class.text-red-600]="k.tone === 'danger' && k.value > 0">{{ k.money ? money(k.value) : k.value.toLocaleString('en-IN') }}</span>
              <span class="text-xs text-gray-500 dark:text-gray-400">{{ k.hint }}</span>
            </a>
          }
        </div>

        @if (!d.hasActivity) {
          <!-- First-time guidance instead of empty charts -->
          <div class="theme-card bg-white p-5 dark:bg-gray-900">
            <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 class="text-base font-semibold">Getting started with {{ moduleLabel }}</h2>
                <p class="text-sm text-gray-500 dark:text-gray-400">Set these up once, in this order. Everything here fills in as you start working.</p>
              </div>
              <span class="text-sm font-medium tabular-nums">{{ doneCount() }} of {{ d.setup.length }} done</span>
            </div>
            <div class="mb-4 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
              <div class="h-full rounded-full bg-[var(--app-accent)] transition-all" [style.width.%]="d.setup.length ? (doneCount() / d.setup.length) * 100 : 0"></div>
            </div>
            <ol class="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
              @for (s of d.setup; track s.key; let i = $index) {
                <li>
                  <a [routerLink]="s.route" [queryParams]="s.queryParams ?? null"
                     class="flex items-center gap-3 rounded-lg border p-3 hover:border-[var(--app-accent)] dark:border-gray-700"
                     [class.border-emerald-200]="s.done" [class.bg-emerald-50]="s.done" [class.border-gray-200]="!s.done">
                    @if (s.done) {
                      <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white"><mat-icon class="text-[18px]">check</mat-icon></span>
                    } @else {
                      <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--app-accent)] text-sm font-bold text-white">{{ i + 1 }}</span>
                    }
                    <span class="flex-1">
                      <span class="block text-sm font-medium">{{ s.label }}</span>
                      <span class="block text-xs text-gray-500">{{ s.done ? s.count + ' added' : s.hint }}</span>
                    </span>
                    <span class="text-xs font-medium text-[var(--app-accent)]">{{ s.done ? 'View' : 'Add' }} →</span>
                  </a>
                </li>
              }
            </ol>
          </div>
        } @else {
          <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div class="theme-card bg-white p-4 dark:bg-gray-900">
              <h2 class="mb-2 flex items-center gap-2 text-sm font-semibold"><mat-icon class="text-[20px]">checklist</mat-icon> Needs action today</h2>
              @if (d.actions.length === 0) {
                <p class="flex items-center gap-2 py-3 text-sm text-emerald-700"><mat-icon>task_alt</mat-icon> All clear. Nothing is waiting.</p>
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
                       class="flex min-w-32 flex-col rounded-lg border border-gray-200 px-3 py-2 hover:border-[var(--app-accent)] dark:border-gray-700"
                       [style.border-color]="s.count > 0 ? 'var(--app-accent)' : null">
                      <span class="flex items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
                        @if (numbered) { <span class="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--app-accent)] text-[10px] font-bold text-white">{{ i + 1 }}</span> }
                        {{ s.label }}
                      </span>
                      @if (s.key === 'stock') {
                        <span class="mt-1 text-lg font-bold tabular-nums">{{ money(s.amount ?? 0) }}</span>
                      } @else {
                        <span class="mt-1 text-2xl font-bold tabular-nums" [class.text-gray-400]="s.count === 0">{{ s.count }}</span>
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
  /** Shown in "Getting started with …". */
  @Input() moduleLabel = '';
  /** Fires once the data is in, so the dashboard can hide its charts until there is something to chart. */
  @Output() loaded = new EventEmitter<Workflow>();

  private readonly api = inject(ApiService);
  protected readonly data = signal<Workflow | null>(null);
  protected readonly doneCount = computed(() => this.data()?.setup.filter((s) => s.done).length ?? 0);

  ngOnInit(): void {
    this.api.get<Workflow>(`/workflow/${this.module.toLowerCase()}`).subscribe({
      next: (res) => {
        if (!res.success) return;
        this.data.set(res.data);
        this.loaded.emit(res.data);
      },
      // Decoration on top of the dashboard: if it fails, the dashboard below still works.
      error: () => undefined,
    });
  }

  protected money(v: number): string {
    return compactRupees(v);
  }

  /** Left edge colour: red/amber only while there is something wrong, green once it is clear. */
  protected kpiColor(k: WorkflowKpi): string {
    if (k.tone === 'danger' && k.value > 0) return '#ef4444';
    if (k.tone === 'warning' && k.value > 0) return '#f59e0b';
    if (k.tone) return '#10b981';
    return 'var(--app-accent)';
  }
}
