import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { PERMISSIONS, type PermissionCode, type TenantModule } from '@pon/shared';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { ApiService } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { ModuleService } from '../../core/auth/module.service';
import { PermissionService } from '../../core/auth/permission.service';
import { compactRupees, type SetupStep, type Workflow, type WorkflowAction, type WorkflowKpi } from '../../shared/components/workflow-panel/workflow-panel.component';

interface QuickAction {
  label: string;
  icon: string;
  route: string;
  permission: PermissionCode;
}

interface ModuleCard {
  key: string;
  module: TenantModule | TenantModule[];
  /** Workflow API module, when the card has live numbers. */
  workflow?: 'PURCHASE' | 'SALES' | 'INVENTORY' | 'HRMS';
  /** Who may see the card's numbers. */
  permission: PermissionCode;
  title: string;
  icon: string;
  color: string;
  dashboard: string;
  actions: QuickAction[];
}

interface AccountsSummary {
  cashAndBank: Array<{ balance: string }>;
  receivable: string;
  payable: string;
  unpostedDocuments: number;
}

const CARDS: ModuleCard[] = [
  {
    key: 'purchase', module: 'PURCHASE', workflow: 'PURCHASE', permission: PERMISSIONS.PO_VIEW, title: 'Purchase', icon: 'shopping_cart', color: '#2563eb', dashboard: '/purchase/dashboard',
    actions: [
      { label: 'New Purchase Order', icon: 'add', route: '/purchase/orders/new', permission: PERMISSIONS.PO_CREATE },
      { label: 'Material Inward', icon: 'local_shipping', route: '/purchase/grns/new', permission: PERMISSIONS.GRN_CREATE },
      { label: 'Purchase Invoice', icon: 'receipt_long', route: '/purchase/invoices/new', permission: PERMISSIONS.INVOICE_CREATE },
    ],
  },
  {
    key: 'sales', module: 'SALES', workflow: 'SALES', permission: PERMISSIONS.SO_VIEW, title: 'Sales', icon: 'point_of_sale', color: '#16a34a', dashboard: '/sales/dashboard',
    actions: [
      { label: 'New Sales Order', icon: 'add', route: '/sales/orders/new', permission: PERMISSIONS.SO_CREATE },
      { label: 'Delivery Plan', icon: 'event_note', route: '/sales/delivery-plan', permission: PERMISSIONS.SO_VIEW },
      { label: 'New Invoice', icon: 'receipt_long', route: '/sales/invoices/new', permission: PERMISSIONS.SI_CREATE },
    ],
  },
  {
    key: 'stock', module: 'INVENTORY', workflow: 'INVENTORY', permission: PERMISSIONS.STOCK_VIEW, title: 'Stock', icon: 'warehouse', color: '#d97706', dashboard: '/inventory/dashboard',
    actions: [
      { label: 'Current Stock', icon: 'inventory', route: '/inventory/stock', permission: PERMISSIONS.STOCK_VIEW },
      { label: 'Stock Transfer', icon: 'swap_horiz', route: '/inventory/transfers', permission: PERMISSIONS.STOCK_TRANSFER },
      { label: 'Stock Adjustment', icon: 'tune', route: '/inventory/adjustments', permission: PERMISSIONS.STOCK_ADJUST },
    ],
  },
  {
    key: 'hrms', module: ['HRMS', 'PAYROLL'], workflow: 'HRMS', permission: PERMISSIONS.HR_DASHBOARD_VIEW, title: 'HRMS', icon: 'badge', color: '#9333ea', dashboard: '/hrms/dashboard',
    actions: [
      { label: 'Attendance', icon: 'event_available', route: '/hrms/attendance', permission: PERMISSIONS.ATTENDANCE_VIEW },
      { label: 'Leave', icon: 'beach_access', route: '/hrms/leave', permission: PERMISSIONS.LEAVE_VIEW },
      { label: 'Run Payroll', icon: 'calculate', route: '/hrms/payroll', permission: PERMISSIONS.PAYROLL_VIEW },
    ],
  },
  {
    key: 'accounts', module: 'ACCOUNTS', permission: PERMISSIONS.ACCOUNTS_VIEW, title: 'Accounts', icon: 'account_balance', color: '#0f766e', dashboard: '/accounts',
    actions: [
      { label: 'New Expense', icon: 'add', route: '/accounts/expenses/new', permission: PERMISSIONS.EXPENSE_CREATE },
      { label: 'Payment', icon: 'north_east', route: '/accounts/vouchers/new/payment', permission: PERMISSIONS.VOUCHER_CREATE },
      { label: 'Receipt', icon: 'south_west', route: '/accounts/vouchers/new/receipt', permission: PERMISSIONS.VOUCHER_CREATE },
    ],
  },
  {
    key: 'crm', module: 'CRM', permission: PERMISSIONS.LEAD_VIEW, title: 'CRM', icon: 'contacts', color: '#db2777', dashboard: '/crm/dashboard',
    actions: [{ label: 'Leads', icon: 'person_search', route: '/leads', permission: PERMISSIONS.LEAD_VIEW }],
  },
];

const TONE_ORDER = { danger: 0, warning: 1, info: 2 } as const;

/**
 * The common landing screen for every tenant: a greeting, everything that
 * needs doing today across the company's modules, a card per module with its
 * key numbers and quick buttons, and a setup checklist until masters exist.
 */
@Component({
  selector: 'app-home',
  imports: [DatePipe, MatIconModule, RouterLink],
  template: `
    <div class="mx-auto flex max-w-7xl flex-col gap-5">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p class="text-sm text-gray-500 dark:text-gray-400">{{ today | date: 'EEEE, d MMMM y' }}</p>
          <h1 class="text-page-title">{{ greeting() }}, {{ firstName() }}</h1>
          <p class="text-sm text-gray-500 dark:text-gray-400">{{ company() }}</p>
        </div>
      </div>

      @if (setupSteps().length && setupDone() < setupSteps().length) {
        <div class="theme-card bg-white p-5 dark:bg-gray-900">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold">Set up your company</h2>
              <p class="text-sm text-gray-500 dark:text-gray-400">A few masters to add once. Then purchase, stock and sales work end to end.</p>
            </div>
            <span class="text-sm font-medium tabular-nums">{{ setupDone() }} of {{ setupSteps().length }} done</span>
          </div>
          <div class="mb-4 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
            <div class="h-full rounded-full bg-[var(--app-accent)]" [style.width.%]="(setupDone() / setupSteps().length) * 100"></div>
          </div>
          <ol class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            @for (s of setupSteps(); track s.key; let i = $index) {
              <li>
                <a [routerLink]="s.route" [queryParams]="s.queryParams ?? null" class="flex items-center gap-3 rounded-lg border p-3 hover:border-[var(--app-accent)] dark:border-gray-700"
                   [class.border-emerald-200]="s.done" [class.bg-emerald-50]="s.done" [class.border-gray-200]="!s.done">
                  @if (s.done) {
                    <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white"><mat-icon class="text-[16px]">check</mat-icon></span>
                  } @else {
                    <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--app-accent)] text-xs font-bold text-white">{{ i + 1 }}</span>
                  }
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm font-medium">{{ s.label }}</span>
                    <span class="block truncate text-xs text-gray-500">{{ s.done ? s.count + ' added' : s.hint }}</span>
                  </span>
                </a>
              </li>
            }
          </ol>
        </div>
      }

      <div class="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div class="theme-card bg-white p-4 dark:bg-gray-900">
          <h2 class="mb-2 flex items-center gap-2 text-sm font-semibold"><mat-icon class="text-[20px]">checklist</mat-icon> Needs action today</h2>
          @if (!loaded()) {
            <p class="py-3 text-sm text-gray-500">Checking...</p>
          } @else if (actions().length === 0) {
            <p class="flex items-center gap-2 py-3 text-sm text-emerald-700"><mat-icon>task_alt</mat-icon> All clear. Nothing is waiting.</p>
          } @else {
            <ul class="flex flex-col gap-1">
              @for (a of actions(); track a.module + a.key) {
                <li>
                  <a [routerLink]="a.route" [queryParams]="a.queryParams ?? null" class="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
                    <span class="flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white"
                          [class.bg-red-600]="a.tone === 'danger'" [class.bg-amber-500]="a.tone === 'warning'" [class.bg-slate-500]="a.tone === 'info'">{{ a.count }}</span>
                    <span class="min-w-0 flex-1">
                      <span class="block">{{ a.text }}@if (a.amount) { <strong class="ml-1 tabular-nums">· {{ money(a.amount) }}</strong> }</span>
                      <span class="text-[11px] uppercase tracking-wide text-gray-400">{{ a.module }}</span>
                    </span>
                    <mat-icon class="text-[18px] text-gray-400">chevron_right</mat-icon>
                  </a>
                </li>
              }
            </ul>
          }
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2">
          @for (c of cards(); track c.key) {
            <div class="theme-card flex flex-col bg-white p-4 dark:bg-gray-900">
              <a [routerLink]="c.dashboard" class="mb-3 flex items-center gap-3">
                <span class="flex h-10 w-10 items-center justify-center rounded-xl text-white" [style.background-color]="c.color"><mat-icon>{{ c.icon }}</mat-icon></span>
                <span class="flex-1 text-base font-semibold">{{ c.title }}</span>
                <span class="text-xs font-medium text-[var(--app-accent)]">Dashboard →</span>
              </a>
              @if (kpisFor(c.key).length) {
                <div class="mb-3 grid grid-cols-2 gap-2">
                  @for (k of kpisFor(c.key); track k.key) {
                    <a [routerLink]="k.route" [queryParams]="k.queryParams ?? null" class="rounded-lg bg-gray-50 px-3 py-2 hover:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700">
                      <span class="block text-[11px] text-gray-500 dark:text-gray-400">{{ k.label }}</span>
                      <span class="block text-lg font-bold tabular-nums" [class.text-red-600]="k.tone === 'danger' && k.value > 0">{{ k.money ? money(k.value) : k.value.toLocaleString('en-IN') }}</span>
                    </a>
                  }
                </div>
              }
              <div class="mt-auto flex flex-wrap gap-2">
                @for (q of c.actions; track q.route) {
                  @if (can(q.permission)) {
                    <a [routerLink]="q.route" class="btn-secondary btn-sm"><mat-icon>{{ q.icon }}</mat-icon> {{ q.label }}</a>
                  }
                }
              </div>
            </div>
          }
        </div>
      </div>
    </div>
  `,
})
export class HomeComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly modules = inject(ModuleService);
  private readonly permissions = inject(PermissionService);

  protected readonly today = new Date();
  protected readonly firstName = computed(() => this.auth.user()?.firstName || 'there');
  protected readonly company = computed(() => this.auth.user()?.tenant?.companyName ?? '');
  protected readonly greeting = computed(() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  });

  /** Module cards this tenant has and this user may open. */
  protected readonly cards = computed(() => CARDS.filter((c) => this.modules.has(c.module) && this.permissions.has(c.permission)));

  private readonly workflows = signal<Record<string, Workflow>>({});
  private readonly accounts = signal<AccountsSummary | null>(null);
  protected readonly loaded = signal(false);

  protected readonly actions = computed(() => {
    const out: Array<WorkflowAction & { module: string }> = [];
    for (const c of this.cards()) {
      const w = this.workflows()[c.key];
      if (w) out.push(...w.actions.map((a) => ({ ...a, module: c.title })));
    }
    const acc = this.accounts();
    if (acc?.unpostedDocuments) {
      out.push({ key: 'unposted', tone: 'warning', text: 'documents not posted to the books', count: acc.unpostedDocuments, route: '/accounts/unposted', module: 'Accounts' });
    }
    return out.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
  });

  /** One checklist across modules; a master shared by two modules appears once. */
  protected readonly setupSteps = computed(() => {
    const seen = new Map<string, SetupStep>();
    for (const c of this.cards()) {
      for (const s of this.workflows()[c.key]?.setup ?? []) if (!seen.has(s.key)) seen.set(s.key, s);
    }
    return [...seen.values()];
  });
  protected readonly setupDone = computed(() => this.setupSteps().filter((s) => s.done).length);

  constructor() {
    const calls = this.cards().map((c) => {
      if (c.workflow) {
        return this.api.get<Workflow>(`/workflow/${c.workflow.toLowerCase()}`).pipe(
          map((res) => [c.key, res.success ? res.data : null] as const),
          catchError(() => of([c.key, null] as const)),
        );
      }
      if (c.key === 'accounts') {
        return this.api.get<AccountsSummary>('/accounts/summary').pipe(
          map((res) => {
            if (res.success) this.accounts.set(res.data);
            return [c.key, null] as const;
          }),
          catchError(() => of([c.key, null] as const)),
        );
      }
      return of([c.key, null] as const);
    });
    if (calls.length === 0) {
      this.loaded.set(true);
      return;
    }
    forkJoin(calls).subscribe((pairs) => {
      const map_: Record<string, Workflow> = {};
      for (const [key, w] of pairs) if (w) map_[key] = w;
      this.workflows.set(map_);
      this.loaded.set(true);
    });
  }

  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  /** Two headline numbers per module card. */
  protected kpisFor(key: string): WorkflowKpi[] {
    if (key === 'accounts') {
      const a = this.accounts();
      if (!a) return [];
      const cash = a.cashAndBank.reduce((s, m) => s + Number(m.balance), 0);
      return [
        { key: 'cash', label: 'Cash & bank', value: cash, money: true, hint: '', route: '/accounts' },
        { key: 'recv', label: 'Customers owe', value: Number(a.receivable), money: true, hint: '', route: '/accounts/reports/outstanding' },
      ];
    }
    const w = this.workflows()[key];
    if (!w) return [];
    const pick: Record<string, string[]> = { purchase: ['receive', 'pay'], sales: ['deliver', 'collect'], stock: ['value', 'low'], hrms: ['present', 'approvals'] };
    return w.kpis.filter((k) => (pick[key] ?? []).includes(k.key));
  }

  protected money(v: number): string {
    return compactRupees(v);
  }
}
