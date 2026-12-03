import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { AccAmountPipe } from '../accounts.pipes';
import type { AccSettings } from '../models/accounts.models';
import { AccountsService } from '../services/accounts.service';

interface Row {
  ledgerId: string;
  name: string;
  groupName: string;
  amount: number;
  side: 'DR' | 'CR';
}

/** Every balance-sheet ledger on one screen, so the starting position can be typed in from the old books in one go. */
@Component({
  selector: 'app-opening-balances',
  imports: [FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Opening Balances' }]" />
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-page-title">Opening Balances</h1>
          <p class="text-sm text-gray-500 dark:text-gray-400">
            Balances as on the books start date
            @if (settings()) { <strong>{{ settings()!.booksStartDate }}</strong> }
            (<a routerLink="/accounts/settings" class="text-accent hover:underline">change</a>). Bank balance, cash in hand, what customers owe you (Dr), what you owe suppliers (Cr), capital, loans.
          </p>
        </div>
        @if (canEdit) {
          <button type="button" class="btn-primary" [disabled]="busy() || loading()" (click)="save()"><mat-icon>save</mat-icon> Save</button>
        }
      </div>

      <div class="theme-card flex flex-wrap gap-6 bg-white p-4 text-sm dark:bg-gray-900">
        <span>Total Dr: <strong class="tabular-nums">{{ totalDr() | accAmount: false }}</strong></span>
        <span>Total Cr: <strong class="tabular-nums">{{ totalCr() | accAmount: false }}</strong></span>
        <span [class.text-red-600]="difference() !== 0" [class.text-green-700]="difference() === 0">
          Difference: <strong class="tabular-nums">{{ difference() | accAmount: false }}</strong>
          @if (difference() !== 0) { (Dr and Cr should be equal; put the balancing figure in Capital) }
        </span>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else {
        <input class="form-input form-input-sm w-64" placeholder="Search ledgers" [ngModel]="search()" (ngModelChange)="search.set($event)" />
        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <table class="w-full text-sm">
            <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
              <tr><th class="px-4 py-2 font-medium">Ledger</th><th class="px-4 py-2 font-medium">Group</th><th class="w-44 px-4 py-2 text-right font-medium">Amount (₹)</th><th class="w-24 px-4 py-2 font-medium">Dr / Cr</th></tr>
            </thead>
            <tbody>
              @for (r of visible(); track r.ledgerId) {
                <tr class="border-t border-gray-100 dark:border-gray-800">
                  <td class="px-4 py-1.5">{{ r.name }}</td>
                  <td class="px-4 py-1.5 text-xs text-gray-500">{{ r.groupName }}</td>
                  <td class="px-4 py-1.5"><input type="number" min="0" step="0.01" class="form-input form-input-sm text-right" [disabled]="!canEdit" [ngModel]="r.amount" (ngModelChange)="set(r, 'amount', $event)" /></td>
                  <td class="px-4 py-1.5">
                    <select class="form-input form-input-sm" [disabled]="!canEdit" [ngModel]="r.side" (ngModelChange)="set(r, 'side', $event)"><option value="DR">Dr</option><option value="CR">Cr</option></select>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
})
export class OpeningBalancesComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  protected readonly canEdit = inject(PermissionService).has(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);

  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly settings = signal<AccSettings | null>(null);
  protected readonly rows = signal<Row[]>([]);
  protected readonly search = signal('');
  private readonly dirty = new Set<string>();

  protected readonly visible = computed(() => {
    const q = this.search().trim().toLowerCase();
    return q ? this.rows().filter((r) => r.name.toLowerCase().includes(q) || r.groupName.toLowerCase().includes(q)) : this.rows();
  });
  protected readonly totalDr = computed(() => this.rows().filter((r) => r.side === 'DR').reduce((s, r) => s + (Number(r.amount) || 0), 0));
  protected readonly totalCr = computed(() => this.rows().filter((r) => r.side === 'CR').reduce((s, r) => s + (Number(r.amount) || 0), 0));
  protected readonly difference = computed(() => Math.round((this.totalDr() - this.totalCr()) * 100) / 100);

  constructor() {
    this.accounts.settings().subscribe((res) => res.success && this.settings.set(res.data));
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.accounts.openingBalances().subscribe({
      next: (res) => {
        this.loading.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.dirty.clear();
        this.rows.set(res.data.rows.map((l) => ({ ledgerId: l.id, name: l.name, groupName: l.groupName, amount: Number(l.openingBalance), side: l.openingType })));
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected set(row: Row, field: 'amount' | 'side', value: unknown): void {
    this.dirty.add(row.ledgerId);
    this.rows.update((rows) => rows.map((r) => (r.ledgerId === row.ledgerId ? { ...r, [field]: field === 'amount' ? Number(value) || 0 : value } : r)));
  }

  protected save(): void {
    const changed = this.rows().filter((r) => this.dirty.has(r.ledgerId));
    if (changed.length === 0) return this.toast.success('Nothing to save.');
    this.busy.set(true);
    this.accounts.saveOpeningBalances({ rows: changed.map((r) => ({ ledgerId: r.ledgerId, openingBalance: Number(r.amount) || 0, openingType: r.side })) }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.toast.success('Opening balances saved.');
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
