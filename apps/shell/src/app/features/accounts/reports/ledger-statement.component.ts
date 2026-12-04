import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { ACC_VOUCHER_TYPE_LABELS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { downloadCsv, num } from '../accounts-export';
import { AccAmountPipe, DrCrPipe } from '../accounts.pipes';
import type { AccLedger, LedgerStatement } from '../models/accounts.models';
import { AccountsService, currentFinancialYear, todayIso } from '../services/accounts.service';

/**
 * Statement of one ledger with running balance. With `data.cashBank` it is the
 * Cash / Bank Book: same report, picker limited to cash and bank ledgers.
 */
@Component({
  selector: 'app-ledger-statement',
  imports: [DatePipe, FormsModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AccAmountPipe, DrCrPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: title }]" />
      <h1 class="text-page-title">{{ title }}</h1>

      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-4 print:hidden dark:bg-gray-900">
        <div class="min-w-64 flex-1">
          <label class="form-label" for="lsLedger">{{ cashBank ? 'Cash / bank account' : 'Ledger' }}</label>
          <select id="lsLedger" class="form-input form-input-sm" [(ngModel)]="ledgerId">
            <option value="">Choose...</option>
            @for (l of ledgers(); track l.id) { <option [value]="l.id">{{ l.name }} ({{ l.groupName }})</option> }
          </select>
        </div>
        <div><label class="form-label" for="lsFrom">From</label><input id="lsFrom" type="date" class="form-input form-input-sm" [(ngModel)]="from" /></div>
        <div><label class="form-label" for="lsTo">To</label><input id="lsTo" type="date" class="form-input form-input-sm" [(ngModel)]="to" /></div>
        <button type="button" class="btn-primary btn-sm" (click)="run()">Show</button>
        @if (report()) { <button type="button" class="btn-secondary btn-sm" (click)="print()"><mat-icon>print</mat-icon> Print</button> <button type="button" class="btn-secondary btn-sm" (click)="exportCsv()"><mat-icon>download</mat-icon> Export</button> }
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (report(); as r) {
        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="border-b border-gray-100 p-4 dark:border-gray-800">
            <div class="text-base font-semibold">{{ r.ledger.name }}</div>
            <div class="text-xs text-gray-500">{{ r.ledger.groupName }} · {{ r.from | date: 'dd MMM yyyy' }} to {{ r.to | date: 'dd MMM yyyy' }}</div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                <tr>
                  <th class="px-3 py-2 font-medium">Date</th><th class="px-3 py-2 font-medium">Particulars</th><th class="px-3 py-2 font-medium">Voucher</th>
                  <th class="px-3 py-2 text-right font-medium">Debit</th><th class="px-3 py-2 text-right font-medium">Credit</th><th class="px-3 py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr class="border-t border-gray-100 bg-gray-50/50 font-medium dark:border-gray-800 dark:bg-gray-800/30">
                  <td class="px-3 py-2" colspan="5">Opening balance</td><td class="px-3 py-2 text-right tabular-nums">{{ r.opening | drCr }}</td>
                </tr>
                @for (l of r.lines; track $index) {
                  <tr class="border-t border-gray-100 dark:border-gray-800">
                    <td class="px-3 py-2 whitespace-nowrap">{{ l.voucherDate | date: 'dd MMM yyyy' }}</td>
                    <td class="px-3 py-2">
                      {{ l.against || '—' }}
                      @if (l.narration) { <span class="block text-xs text-gray-500">{{ l.narration }}</span> }
                    </td>
                    <td class="px-3 py-2 text-xs whitespace-nowrap">{{ typeLabel(l.voucherType) }}<span class="block font-mono text-gray-500">{{ l.voucherNumber }}</span></td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ l.debit | accAmount }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ l.credit | accAmount }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ l.balance | drCr }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="px-3 py-8 text-center text-gray-500">No entries in this period.</td></tr>
                }
              </tbody>
              <tfoot>
                <tr class="border-t-2 border-gray-200 font-semibold dark:border-gray-700">
                  <td class="px-3 py-2" colspan="3">Total / Closing balance</td>
                  <td class="px-3 py-2 text-right tabular-nums">{{ r.totalDebit | accAmount: false }}</td>
                  <td class="px-3 py-2 text-right tabular-nums">{{ r.totalCredit | accAmount: false }}</td>
                  <td class="px-3 py-2 text-right tabular-nums">{{ r.closing | drCr }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      }
    </div>
  `,
})
export class LedgerStatementComponent {
  private readonly accounts = inject(AccountsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly cashBank = this.route.snapshot.data['cashBank'] === true;
  protected readonly title = this.cashBank ? 'Cash / Bank Book' : 'Ledger Statement';
  protected readonly ledgers = signal<AccLedger[]>([]);
  protected readonly report = signal<LedgerStatement | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected ledgerId = this.route.snapshot.queryParamMap.get('ledgerId') ?? '';
  protected from = this.route.snapshot.queryParamMap.get('from') ?? currentFinancialYear().from;
  protected to = this.route.snapshot.queryParamMap.get('to') ?? todayIso();


  constructor() {
    this.accounts.ledgers(this.cashBank ? { kinds: 'CASH,BANK' } : {}).subscribe((res) => {
      if (!res.success) return;
      this.ledgers.set(res.data);
      if (!this.ledgerId && this.cashBank) this.ledgerId = res.data[0]?.id ?? '';
      if (this.ledgerId) this.run();
    });
  }

  protected typeLabel(type: string): string {
    return ACC_VOUCHER_TYPE_LABELS[type as keyof typeof ACC_VOUCHER_TYPE_LABELS] ?? type;
  }

  protected run(): void {
    if (!this.ledgerId) return;
    void this.router.navigate([], { queryParams: { ledgerId: this.ledgerId, from: this.from, to: this.to }, replaceUrl: true });
    this.loading.set(true);
    this.error.set(null);
    this.accounts.ledgerStatement({ ledgerId: this.ledgerId, from: this.from, to: this.to }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.report.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected exportCsv(): void {
    const r = this.report();
    if (!r) return;
    const side = (v: string) => (Number(v) >= 0 ? 'Dr' : 'Cr');
    downloadCsv(`ledger-${r.ledger.name}-${r.from}-to-${r.to}`.replace(/[^\w.-]+/g, '_'), [
      [r.ledger.name, r.ledger.groupName],
      ['Date', 'Voucher type', 'Voucher no.', 'Against', 'Narration', 'Reference', 'Debit', 'Credit', 'Balance', ''],
      ['', '', '', 'Opening balance', '', '', '', '', Math.abs(num(r.opening)), side(r.opening)],
      ...r.lines.map((l) => [l.voucherDate, l.voucherType, l.voucherNumber, l.against, l.narration, l.referenceNumber, num(l.debit) || null, num(l.credit) || null, Math.abs(num(l.balance)), side(l.balance)]),
      ['', '', '', 'Closing balance', '', '', num(r.totalDebit), num(r.totalCredit), Math.abs(num(r.closing)), side(r.closing)],
    ]);
  }

  protected print(): void {
    window.print();
  }
}
