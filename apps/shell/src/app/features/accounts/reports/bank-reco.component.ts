import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ACC_VOUCHER_TYPE_LABELS, PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { downloadCsv, num } from '../accounts-export';
import { AccAmountPipe } from '../accounts.pipes';
import type { AccLedger, BankReco } from '../models/accounts.models';
import { AccountsService, todayIso } from '../services/accounts.service';

/**
 * Bank reconciliation: enter the date each entry appears on the bank
 * statement. Whatever is left uncleared explains the gap between the books
 * and the bank balance.
 */
@Component({
  selector: 'app-bank-reco',
  imports: [DatePipe, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Bank Reconciliation' }]" />
      <h1 class="text-page-title">Bank Reconciliation</h1>

      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-4 print:hidden dark:bg-gray-900">
        <div>
          <label class="form-label" for="brBank">Bank account</label>
          <select id="brBank" class="form-input form-input-sm" [(ngModel)]="ledgerId">
            @for (b of banks(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
          </select>
        </div>
        <div><label class="form-label" for="brAsOf">Statement date</label><input id="brAsOf" type="date" class="form-input form-input-sm" [(ngModel)]="asOf" /></div>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" [(ngModel)]="showCleared" /> Show recently cleared</label>
        <button type="button" class="btn-primary btn-sm" [disabled]="!ledgerId" (click)="run()">Show</button>
        <button type="button" class="btn-secondary btn-sm" [disabled]="!reco()" (click)="exportCsv()"><mat-icon>download</mat-icon> Export</button>
      </div>

      @if (banks().length === 0 && loaded()) {
        <div class="theme-card bg-white p-4 text-sm dark:bg-gray-900">No bank account in Accounts yet. <a routerLink="/accounts/ledgers" [queryParams]="{ new: 'BANK' }" class="text-accent hover:underline">Add one</a>.</div>
      } @else if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (reco(); as r) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Balance as per books</p><p class="text-xl font-semibold tabular-nums">{{ drCrText(r.bookBalance) }}</p></div>
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Less: deposits not yet in bank</p><p class="text-xl font-semibold tabular-nums">₹{{ pendingDeposits() | accAmount: false }}</p></div>
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Add: payments not yet out of bank</p><p class="text-xl font-semibold tabular-nums">₹{{ pendingPayments() | accAmount: false }}</p></div>
          <div class="theme-card border-l-4 border-[var(--app-accent)] bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Balance as per bank (should match statement)</p><p class="text-xl font-semibold tabular-nums">{{ drCrText(bankBalance()) }}</p></div>
        </div>

        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-3 py-2 text-sm dark:border-gray-800">
            <span>{{ pendingCount() }} entr{{ pendingCount() === 1 ? 'y' : 'ies' }} not cleared as on {{ r.asOf | date: 'dd MMM yyyy' }}</span>
            @if (canSave) {
              <div class="flex gap-2">
                <button type="button" class="btn-secondary btn-sm" (click)="fillVoucherDates()" title="Use the voucher date as the bank date for every empty row">Fill voucher dates</button>
                <button type="button" class="btn-primary btn-sm" [disabled]="saving() || changedCount() === 0" (click)="save()">Save ({{ changedCount() }})</button>
              </div>
            }
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                <tr><th class="px-3 py-2 font-medium">Date</th><th class="px-3 py-2 font-medium">Voucher</th><th class="px-3 py-2 font-medium">Particulars</th><th class="px-3 py-2 font-medium">Ref.</th><th class="px-3 py-2 text-right font-medium">Deposit</th><th class="px-3 py-2 text-right font-medium">Withdrawal</th><th class="w-44 px-3 py-2 font-medium">Bank date</th></tr>
              </thead>
              <tbody>
                @for (i of r.items; track i.lineId) {
                  <tr class="border-t border-gray-100 dark:border-gray-800" [class.bg-green-50]="!!dates[i.lineId]">
                    <td class="px-3 py-1.5 whitespace-nowrap">{{ i.voucherDate | date: 'dd MMM yy' }}</td>
                    <td class="px-3 py-1.5 whitespace-nowrap">{{ typeLabel(i.voucherType) }}<span class="block font-mono text-xs text-gray-500">{{ i.voucherNumber }}</span></td>
                    <td class="px-3 py-1.5">{{ i.against }}<span class="block text-xs text-gray-500">{{ i.narration }}</span></td>
                    <td class="px-3 py-1.5 text-xs">{{ i.referenceNumber }}</td>
                    <td class="px-3 py-1.5 text-right tabular-nums">{{ i.deposit | accAmount }}</td>
                    <td class="px-3 py-1.5 text-right tabular-nums">{{ i.withdrawal | accAmount }}</td>
                    <td class="px-3 py-1.5">
                      @if (canSave) {
                        <input type="date" class="form-input form-input-sm" [min]="i.voucherDate" [(ngModel)]="dates[i.lineId]" (ngModelChange)="touch()" [attr.aria-label]="'Bank date for ' + i.voucherNumber" />
                      } @else { {{ i.bankDate ? (i.bankDate | date: 'dd MMM yy') : '—' }} }
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="px-3 py-10 text-center text-gray-500">Everything is reconciled up to this date.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>
        <p class="text-xs text-gray-500">Enter the date shown on the bank statement and Save. Cleared entries drop off next time; tick "Show recently cleared" to correct one.</p>
      }
    </div>
  `,
})
export class BankRecoComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  protected readonly canSave = inject(PermissionService).has(PERMISSIONS.VOUCHER_CREATE);

  protected readonly banks = signal<AccLedger[]>([]);
  protected readonly loaded = signal(false);
  protected ledgerId = inject(ActivatedRoute).snapshot.queryParamMap.get('ledgerId') ?? '';
  protected asOf = todayIso();
  protected showCleared = false;
  protected readonly reco = signal<BankReco | null>(null);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  /** lineId → bank date being edited (starts from the saved value). */
  protected dates: Record<string, string | null> = {};
  private readonly version = signal(0);

  /** Live figures: they move as dates are filled in, before saving. */
  private readonly pendingItems = computed(() => {
    this.version();
    const r = this.reco();
    if (!r) return [];
    return r.items.filter((i) => {
      const d = this.dates[i.lineId];
      return !d || d > r.asOf;
    });
  });
  protected readonly pendingCount = computed(() => this.pendingItems().length);
  protected readonly pendingDeposits = computed(() => this.pendingItems().reduce((s, i) => s + Number(i.deposit), 0));
  protected readonly pendingPayments = computed(() => this.pendingItems().reduce((s, i) => s + Number(i.withdrawal), 0));
  protected readonly bankBalance = computed(() => Number(this.reco()?.bookBalance ?? 0) - this.pendingDeposits() + this.pendingPayments());
  protected readonly changedCount = computed(() => {
    this.version();
    return (this.reco()?.items ?? []).filter((i) => (this.dates[i.lineId] || null) !== i.bankDate).length;
  });

  constructor() {
    this.accounts.ledgers({ kinds: 'BANK' }).subscribe((res) => {
      this.loaded.set(true);
      if (!res.success) return;
      this.banks.set(res.data.filter((l) => l.isActive));
      if (!this.ledgerId) this.ledgerId = this.banks()[0]?.id ?? '';
      if (this.ledgerId) this.run();
    });
  }

  protected typeLabel(t: string): string {
    return ACC_VOUCHER_TYPE_LABELS[t as keyof typeof ACC_VOUCHER_TYPE_LABELS] ?? t;
  }

  protected drCrText(v: string | number): string {
    const n = Number(v);
    const s = `₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return n < 0 ? `${s} OD` : s;
  }

  protected touch(): void {
    this.version.update((v) => v + 1);
  }

  protected run(): void {
    if (!this.ledgerId) return;
    this.loading.set(true);
    this.error.set(null);
    this.accounts.bankReco({ ledgerId: this.ledgerId, asOf: this.asOf, showCleared: this.showCleared || undefined }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (!res.success) return this.error.set(res.error.message);
        this.dates = Object.fromEntries(res.data.items.map((i) => [i.lineId, i.bankDate]));
        this.reco.set(res.data);
        this.touch();
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected fillVoucherDates(): void {
    for (const i of this.reco()?.items ?? []) if (!this.dates[i.lineId]) this.dates[i.lineId] = i.voucherDate;
    this.touch();
  }

  protected save(): void {
    const rows = (this.reco()?.items ?? [])
      .filter((i) => (this.dates[i.lineId] || null) !== i.bankDate)
      .map((i) => ({ lineId: i.lineId, bankDate: this.dates[i.lineId] || null }));
    if (rows.length === 0) return;
    this.saving.set(true);
    this.accounts.saveBankReco(rows).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.toast.success(`${res.data.cleared} entr${res.data.cleared === 1 ? 'y' : 'ies'} reconciled.`);
        this.run();
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected exportCsv(): void {
    const r = this.reco();
    if (!r) return;
    downloadCsv(`bank-reco-${r.ledger.name}-${r.asOf}`.replace(/[^\w.-]+/g, '_'), [
      [`Bank reconciliation: ${r.ledger.name} as on ${r.asOf}`],
      ['Balance as per books', num(r.bookBalance)],
      ['Less: deposits not cleared', num(r.depositsNotCleared)],
      ['Add: payments not cleared', num(r.paymentsNotCleared)],
      ['Balance as per bank', num(r.bankBalance)],
      [],
      ['Date', 'Voucher', 'Particulars', 'Narration', 'Reference', 'Deposit', 'Withdrawal', 'Bank date'],
      ...r.items.map((i) => [i.voucherDate, i.voucherNumber, i.against, i.narration, i.referenceNumber, num(i.deposit) || null, num(i.withdrawal) || null, i.bankDate]),
    ]);
  }
}
