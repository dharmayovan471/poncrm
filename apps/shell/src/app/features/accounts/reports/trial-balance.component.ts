import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { downloadCsv, num } from '../accounts-export';
import { AccAmountPipe, DrCrPipe } from '../accounts.pipes';
import type { TrialBalance } from '../models/accounts.models';
import { AccountsService, currentFinancialYear, todayIso } from '../services/accounts.service';

@Component({
  selector: 'app-trial-balance',
  imports: [DatePipe, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe, DrCrPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Trial Balance' }]" />
      <h1 class="text-page-title">Trial Balance</h1>
      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-4 print:hidden dark:bg-gray-900">
        <div><label class="form-label" for="tbFrom">From</label><input id="tbFrom" type="date" class="form-input form-input-sm" [(ngModel)]="from" /></div>
        <div><label class="form-label" for="tbTo">To</label><input id="tbTo" type="date" class="form-input form-input-sm" [(ngModel)]="to" /></div>
        <button type="button" class="btn-primary btn-sm" (click)="run()">Show</button>
        <button type="button" class="btn-secondary btn-sm" (click)="print()"><mat-icon>print</mat-icon> Print</button>
        <button type="button" class="btn-secondary btn-sm" (click)="exportCsv()"><mat-icon>download</mat-icon> Export</button>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (tb(); as t) {
        @if (+t.openingDifference !== 0) {
          <div class="theme-card flex items-center gap-2 border-l-4 border-amber-500 bg-white p-3 text-sm dark:bg-gray-900">
            <mat-icon class="text-amber-600">warning</mat-icon>
            Difference in opening balances: <strong>{{ t.openingDifference | drCr }}</strong>.
            <a routerLink="/accounts/opening-balances" class="text-accent hover:underline">Fix opening balances</a>
          </div>
        }
        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="border-b border-gray-100 p-3 text-xs text-gray-500 dark:border-gray-800">{{ t.from | date: 'dd MMM yyyy' }} to {{ t.to | date: 'dd MMM yyyy' }}</div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                <tr>
                  <th class="px-3 py-2 font-medium">Particulars</th><th class="px-3 py-2 text-right font-medium">Opening</th>
                  <th class="px-3 py-2 text-right font-medium">Debit</th><th class="px-3 py-2 text-right font-medium">Credit</th>
                  <th class="px-3 py-2 text-right font-medium">Closing Dr</th><th class="px-3 py-2 text-right font-medium">Closing Cr</th>
                </tr>
              </thead>
              <tbody>
                @for (g of t.groups; track g.groupId) {
                  <tr class="border-t border-gray-200 bg-gray-50/60 font-semibold dark:border-gray-700 dark:bg-gray-800/30">
                    <td class="px-3 py-2" colspan="4">{{ g.groupName }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ g.closingDr | accAmount }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ g.closingCr | accAmount }}</td>
                  </tr>
                  @for (r of g.rows; track r.ledgerId) {
                    <tr class="border-t border-gray-100 dark:border-gray-800">
                      <td class="px-3 py-1.5 pl-8"><a [routerLink]="['/accounts/reports/ledger']" [queryParams]="{ ledgerId: r.ledgerId, from: t.from, to: t.to }" class="hover:underline">{{ r.name }}</a></td>
                      <td class="px-3 py-1.5 text-right tabular-nums">{{ +r.opening ? (r.opening | drCr) : '—' }}</td>
                      <td class="px-3 py-1.5 text-right tabular-nums">{{ r.debit | accAmount }}</td>
                      <td class="px-3 py-1.5 text-right tabular-nums">{{ r.credit | accAmount }}</td>
                      <td class="px-3 py-1.5 text-right tabular-nums">{{ +r.closing > 0 ? (r.closing | accAmount) : '' }}</td>
                      <td class="px-3 py-1.5 text-right tabular-nums">{{ +r.closing < 0 ? (r.closing | accAmount) : '' }}</td>
                    </tr>
                  }
                } @empty {
                  <tr><td colspan="6" class="px-3 py-10 text-center text-gray-500">No balances yet.</td></tr>
                }
              </tbody>
              <tfoot>
                <tr class="border-t-2 border-gray-300 font-semibold dark:border-gray-600">
                  <td class="px-3 py-2">Grand total</td><td></td>
                  <td class="px-3 py-2 text-right tabular-nums">{{ t.totals.debit | accAmount: false }}</td>
                  <td class="px-3 py-2 text-right tabular-nums">{{ t.totals.credit | accAmount: false }}</td>
                  <td class="px-3 py-2 text-right tabular-nums">{{ t.totals.closingDr | accAmount: false }}</td>
                  <td class="px-3 py-2 text-right tabular-nums">{{ t.totals.closingCr | accAmount: false }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      }
    </div>
  `,
})
export class TrialBalanceComponent {
  private readonly accounts = inject(AccountsService);
  protected from = currentFinancialYear().from;
  protected to = todayIso();
  protected readonly tb = signal<TrialBalance | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.run();
  }

  protected run(): void {
    this.loading.set(true);
    this.error.set(null);
    this.accounts.trialBalance({ from: this.from, to: this.to }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.tb.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected exportCsv(): void {
    const t = this.tb();
    if (!t) return;
    const rows: Array<Array<string | number | null>> = [['Group', 'Code', 'Ledger', 'Opening (Dr+ / Cr-)', 'Debit', 'Credit', 'Closing Dr', 'Closing Cr']];
    for (const g of t.groups) {
      for (const r of g.rows) {
        const c = num(r.closing);
        rows.push([g.groupName, r.code, r.name, num(r.opening), num(r.debit), num(r.credit), c > 0 ? c : null, c < 0 ? -c : null]);
      }
    }
    rows.push([], ['Total', '', '', num(t.totals.opening), num(t.totals.debit), num(t.totals.credit), num(t.totals.closingDr), num(t.totals.closingCr)]);
    downloadCsv(`trial-balance-${t.from}-to-${t.to}`, rows);
  }

  protected print(): void {
    window.print();
  }
}
