import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { ACC_VOUCHER_TYPE_LABELS, PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { downloadCsv, num } from '../accounts-export';
import { AccAmountPipe } from '../accounts.pipes';
import type { TdsReport } from '../models/accounts.models';
import { AccountsService, monthStartIso, todayIso } from '../services/accounts.service';

type Side = 'PAYABLE' | 'RECEIVABLE';

/** TDS we deducted (and must deposit), or TDS customers deducted from us (to claim). */
@Component({
  selector: 'app-tds-report',
  imports: [DatePipe, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'TDS' }]" />
      <h1 class="text-page-title">TDS Report</h1>

      <div class="flex flex-wrap items-end gap-3 print:hidden">
        <div class="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm dark:bg-gray-800">
          <button type="button" class="rounded-md px-3 py-1.5" [class]="side() === 'PAYABLE' ? 'bg-white font-semibold shadow-sm dark:bg-gray-900' : 'text-gray-600 dark:text-gray-400'" (click)="setSide('PAYABLE')">TDS deducted by us</button>
          <button type="button" class="rounded-md px-3 py-1.5" [class]="side() === 'RECEIVABLE' ? 'bg-white font-semibold shadow-sm dark:bg-gray-900' : 'text-gray-600 dark:text-gray-400'" (click)="setSide('RECEIVABLE')">TDS deducted by customers</button>
        </div>
        <div><label class="form-label" for="tFrom">From</label><input id="tFrom" type="date" class="form-input form-input-sm" [(ngModel)]="from" /></div>
        <div><label class="form-label" for="tTo">To</label><input id="tTo" type="date" class="form-input form-input-sm" [(ngModel)]="to" /></div>
        <button type="button" class="btn-primary btn-sm" (click)="run()">Show</button>
        <button type="button" class="btn-secondary btn-sm" (click)="exportCsv()"><mat-icon>download</mat-icon> Export</button>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (r(); as t) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Opening balance</p><p class="text-xl font-semibold tabular-nums">₹{{ t.opening | accAmount: false }}</p></div>
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Deducted in period</p><p class="text-xl font-semibold tabular-nums">₹{{ t.deducted | accAmount: false }}</p></div>
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">{{ t.side === 'PAYABLE' ? 'Deposited to government' : 'Adjusted / claimed' }}</p><p class="text-xl font-semibold tabular-nums">₹{{ t.settled | accAmount: false }}</p></div>
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">{{ t.side === 'PAYABLE' ? 'Still to deposit' : 'Still to claim' }}</p><p class="text-xl font-semibold tabular-nums" [class.text-red-600]="t.side === 'PAYABLE' && +t.closing > 0">₹{{ t.closing | accAmount: false }}</p></div>
        </div>
        @if (t.side === 'PAYABLE' && +t.closing > 0 && canEnter) {
          <p class="text-sm">Deposited the TDS? Record it as a <a routerLink="/accounts/vouchers/new/payment" [queryParams]="{ ledgerId: t.ledgerId }" class="text-accent hover:underline">Payment to TDS Payable</a>.</p>
        }

        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="border-b border-gray-100 px-3 py-2 text-sm font-semibold dark:border-gray-800">Party-wise</div>
          <table class="w-full text-sm">
            <thead class="text-left text-xs uppercase tracking-wide text-gray-500"><tr><th class="px-3 py-2 font-medium">Party</th><th class="px-3 py-2 text-right font-medium">Entries</th><th class="px-3 py-2 text-right font-medium">Amount paid / received</th><th class="px-3 py-2 text-right font-medium">TDS</th></tr></thead>
            <tbody>
              @for (p of t.parties; track p.name) {
                <tr class="border-t border-gray-100 dark:border-gray-800"><td class="px-3 py-1.5">{{ p.name }}</td><td class="px-3 py-1.5 text-right tabular-nums">{{ p.count }}</td><td class="px-3 py-1.5 text-right tabular-nums">{{ p.gross | accAmount }}</td><td class="px-3 py-1.5 text-right font-medium tabular-nums">{{ p.tds | accAmount: false }}</td></tr>
              } @empty {
                <tr><td colspan="4" class="px-3 py-6 text-center text-gray-500">No TDS in this period.</td></tr>
              }
            </tbody>
          </table>
        </div>

        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="border-b border-gray-100 px-3 py-2 text-sm font-semibold dark:border-gray-800">Entries</div>
          <table class="w-full text-sm">
            <thead class="text-left text-xs uppercase tracking-wide text-gray-500"><tr><th class="px-3 py-2 font-medium">Date</th><th class="px-3 py-2 font-medium">Voucher</th><th class="px-3 py-2 font-medium">Party / Narration</th><th class="px-3 py-2 text-right font-medium">Deducted</th><th class="px-3 py-2 text-right font-medium">{{ t.side === 'PAYABLE' ? 'Deposited' : 'Adjusted' }}</th></tr></thead>
            <tbody>
              @for (e of t.deductions; track e.voucherId) {
                <tr class="border-t border-gray-100 dark:border-gray-800">
                  <td class="px-3 py-1.5 whitespace-nowrap">{{ e.voucherDate | date: 'dd MMM yy' }}</td>
                  <td class="px-3 py-1.5"><a [routerLink]="['/accounts/vouchers', e.voucherId, 'print']" class="hover:underline">{{ e.voucherNumber }}</a></td>
                  <td class="px-3 py-1.5">{{ e.partyName }}<span class="block text-xs text-gray-500">{{ e.narration }}</span></td>
                  <td class="px-3 py-1.5 text-right tabular-nums">{{ e.tds | accAmount: false }}</td><td></td>
                </tr>
              }
              @for (e of t.settlements; track e.voucherId) {
                <tr class="border-t border-gray-100 dark:border-gray-800">
                  <td class="px-3 py-1.5 whitespace-nowrap">{{ e.voucherDate | date: 'dd MMM yy' }}</td>
                  <td class="px-3 py-1.5"><a [routerLink]="['/accounts/vouchers', e.voucherId, 'print']" class="hover:underline">{{ e.voucherNumber }}</a></td>
                  <td class="px-3 py-1.5">{{ typeLabel(e.voucherType) }}<span class="block text-xs text-gray-500">{{ e.narration }}</span></td>
                  <td></td><td class="px-3 py-1.5 text-right tabular-nums">{{ e.tds | accAmount: false }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
})
export class TdsReportComponent {
  private readonly accounts = inject(AccountsService);
  protected readonly canEnter = inject(PermissionService).has(PERMISSIONS.VOUCHER_CREATE);
  protected readonly side = signal<Side>('PAYABLE');
  protected from = monthStartIso();
  protected to = todayIso();
  protected readonly r = signal<TdsReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.run();
  }

  protected typeLabel(t: string): string {
    return ACC_VOUCHER_TYPE_LABELS[t as keyof typeof ACC_VOUCHER_TYPE_LABELS] ?? t;
  }

  protected setSide(side: Side): void {
    this.side.set(side);
    this.run();
  }

  protected run(): void {
    this.loading.set(true);
    this.error.set(null);
    this.accounts.tdsReport({ from: this.from, to: this.to, side: this.side() }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.r.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected exportCsv(): void {
    const t = this.r();
    if (!t) return;
    downloadCsv(`tds-${t.side.toLowerCase()}-${t.from}-to-${t.to}`, [
      ['Date', 'Voucher', 'Type', 'Party', 'Narration', 'Amount paid/received', 'TDS deducted', t.side === 'PAYABLE' ? 'Deposited' : 'Adjusted'],
      ...t.deductions.map((e) => [e.voucherDate, e.voucherNumber, this.typeLabel(e.voucherType), e.partyName, e.narration, num(e.gross), num(e.tds), null]),
      ...t.settlements.map((e) => [e.voucherDate, e.voucherNumber, this.typeLabel(e.voucherType), e.partyName, e.narration, null, null, num(e.tds)]),
      [],
      ['Opening', '', '', '', '', '', num(t.opening)],
      ['Closing', '', '', '', '', '', num(t.closing)],
    ]);
  }
}
