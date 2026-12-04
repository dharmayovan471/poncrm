import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ACC_AGEING_BUCKETS, PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { downloadCsv, num } from '../accounts-export';
import { AccAmountPipe } from '../accounts.pipes';
import type { OpenBill, Outstanding } from '../models/accounts.models';
import { AccountsService, todayIso } from '../services/accounts.service';

type Side = 'PAYABLE' | 'RECEIVABLE';

/** Payables (what we owe suppliers) and receivables (what customers owe us), bill-wise and aged. */
@Component({
  selector: 'app-outstanding',
  imports: [DatePipe, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Outstanding' }]" />
      <h1 class="text-page-title">Outstanding</h1>

      <div class="flex flex-wrap items-end gap-3 print:hidden">
        <div class="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm dark:bg-gray-800">
          <button type="button" class="rounded-md px-3 py-1.5" [class]="side() === 'RECEIVABLE' ? 'bg-white font-semibold shadow-sm dark:bg-gray-900' : 'text-gray-600 dark:text-gray-400'" (click)="setSide('RECEIVABLE')">Receivables (customers)</button>
          <button type="button" class="rounded-md px-3 py-1.5" [class]="side() === 'PAYABLE' ? 'bg-white font-semibold shadow-sm dark:bg-gray-900' : 'text-gray-600 dark:text-gray-400'" (click)="setSide('PAYABLE')">Payables (suppliers)</button>
        </div>
        <div><label class="form-label" for="osAsOf">As on</label><input id="osAsOf" type="date" class="form-input form-input-sm" [(ngModel)]="asOf" /></div>
        <button type="button" class="btn-primary btn-sm" (click)="run()">Show</button>
        <button type="button" class="btn-secondary btn-sm" (click)="print()"><mat-icon>print</mat-icon> Print</button>
        <button type="button" class="btn-secondary btn-sm" (click)="exportCsv()"><mat-icon>download</mat-icon> Export</button>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (data(); as d) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Total {{ side() === 'PAYABLE' ? 'payable' : 'receivable' }}</p><p class="text-xl font-semibold tabular-nums">₹{{ d.totals.balance | accAmount: false }}</p></div>
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Against bills</p><p class="text-xl font-semibold tabular-nums">₹{{ d.totals.pendingBills | accAmount: false }}</p></div>
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">Overdue (past due date)</p><p class="text-xl font-semibold tabular-nums text-red-600">₹{{ d.totals.overdue | accAmount: false }}</p></div>
          <div class="theme-card bg-white p-4 dark:bg-gray-900"><p class="text-xs text-gray-500">On account / advance</p><p class="text-xl font-semibold tabular-nums">₹{{ d.totals.onAccount | accAmount: false }}</p></div>
        </div>

        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                <tr>
                  <th class="px-3 py-2 font-medium">{{ side() === 'PAYABLE' ? 'Supplier / creditor' : 'Customer / debtor' }}</th>
                  @for (b of buckets; track b.key) { <th class="px-3 py-2 text-right font-medium">{{ b.label }}</th> }
                  <th class="px-3 py-2 text-right font-medium">On account</th>
                  <th class="px-3 py-2 text-right font-medium">Total (₹)</th>
                  <th class="px-3 py-2 print:hidden"></th>
                </tr>
              </thead>
              <tbody>
                @for (p of d.parties; track p.ledgerId) {
                  <tr class="cursor-pointer border-t border-gray-100 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800/40" (click)="toggle(p.ledgerId)">
                    <td class="px-3 py-2">
                      <span class="font-medium">{{ p.name }}</span>
                      <span class="block text-xs text-gray-500">{{ p.billCount }} open bill{{ p.billCount === 1 ? '' : 's' }}@if (+p.overdue > 0) { · <span class="text-red-600">₹{{ p.overdue | accAmount: false }} overdue</span> }</span>
                    </td>
                    @for (b of buckets; track b.key) { <td class="px-3 py-2 text-right tabular-nums">{{ p.buckets[b.key] | accAmount }}</td> }
                    <td class="px-3 py-2 text-right tabular-nums" [class.text-green-700]="+p.onAccount < 0">{{ signed(p.onAccount) }}</td>
                    <td class="px-3 py-2 text-right font-semibold tabular-nums">{{ signed(p.balance) }}</td>
                    <td class="px-3 py-2 text-right whitespace-nowrap print:hidden" (click)="$event.stopPropagation()">
                      @if (canEnter && +p.balance > 0) {
                        <a class="btn-secondary btn-sm" [routerLink]="['/accounts/vouchers/new', side() === 'PAYABLE' ? 'payment' : 'receipt']" [queryParams]="{ ledgerId: p.ledgerId }">{{ side() === 'PAYABLE' ? 'Pay' : 'Receive' }}</a>
                      }
                      <a class="ml-1 text-xs font-medium text-accent hover:underline" [routerLink]="['/accounts/reports/ledger']" [queryParams]="{ ledgerId: p.ledgerId }">Ledger</a>
                    </td>
                  </tr>
                  @if (openId() === p.ledgerId) {
                    <tr class="bg-gray-50 dark:bg-gray-800/40">
                      <td colspan="9" class="px-6 py-2">
                        @if (bills(); as list) {
                          @if (list.length === 0) {
                            <p class="text-xs text-gray-500">No open bills. The whole balance is on account (opening balance or unallocated payments).</p>
                          } @else {
                            <table class="w-full text-xs">
                              <thead class="text-left text-gray-500"><tr><th class="py-1 font-medium">Bill</th><th class="py-1 font-medium">Bill date</th><th class="py-1 font-medium">Due date</th><th class="py-1 text-right font-medium">Age (days)</th><th class="py-1 text-right font-medium">Bill amount</th><th class="py-1 text-right font-medium">Settled</th><th class="py-1 text-right font-medium">Pending</th></tr></thead>
                              <tbody>
                                @for (b of list; track b.billVoucherId) {
                                  <tr class="border-t border-gray-200 dark:border-gray-700">
                                    <td class="py-1">{{ b.billNumber }}@if (b.referenceNumber) { <span class="text-gray-500"> · {{ b.referenceNumber }}</span> }</td>
                                    <td class="py-1">{{ b.billDate | date: 'dd MMM yyyy' }}</td>
                                    <td class="py-1" [class.text-red-600]="b.overdueDays > 0">{{ b.dueDate | date: 'dd MMM yyyy' }}@if (b.overdueDays > 0) { · {{ b.overdueDays }}d overdue }</td>
                                    <td class="py-1 text-right tabular-nums">{{ b.ageDays }}</td>
                                    <td class="py-1 text-right tabular-nums">{{ b.amount | accAmount: false }}</td>
                                    <td class="py-1 text-right tabular-nums">{{ b.settled | accAmount }}</td>
                                    <td class="py-1 text-right font-medium tabular-nums">{{ b.pending | accAmount: false }}</td>
                                  </tr>
                                }
                              </tbody>
                            </table>
                          }
                        } @else { <mat-spinner diameter="18" /> }
                      </td>
                    </tr>
                  }
                } @empty {
                  <tr><td colspan="9" class="px-3 py-10 text-center text-gray-500">Nothing outstanding on this date.</td></tr>
                }
              </tbody>
              @if (d.parties.length) {
                <tfoot>
                  <tr class="border-t-2 border-gray-200 font-semibold dark:border-gray-700">
                    <td class="px-3 py-2">Total</td>
                    @for (b of buckets; track b.key) { <td class="px-3 py-2 text-right tabular-nums">{{ d.totals.buckets[b.key] | accAmount }}</td> }
                    <td class="px-3 py-2 text-right tabular-nums">{{ signed(d.totals.onAccount) }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ signed(d.totals.balance) }}</td>
                    <td class="print:hidden"></td>
                  </tr>
                </tfoot>
              }
            </table>
          </div>
        </div>
        <p class="text-xs text-gray-500">
          Ageing is counted from the bill date. "On account" is the part of a balance no bill explains: opening balances, advances and payments not set against a bill.
          A negative amount means the party is in advance (they have paid us more, or we have paid them more, than the bills).
        </p>
      }
    </div>
  `,
})
export class OutstandingComponent {
  private readonly accounts = inject(AccountsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly canEnter = inject(PermissionService).has(PERMISSIONS.VOUCHER_CREATE);
  protected readonly buckets = ACC_AGEING_BUCKETS;

  protected readonly side = signal<Side>(this.route.snapshot.queryParamMap.get('side') === 'PAYABLE' ? 'PAYABLE' : 'RECEIVABLE');
  protected asOf = todayIso();
  protected readonly data = signal<Outstanding | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly openId = signal<string | null>(null);
  protected readonly bills = signal<OpenBill[] | null>(null);

  constructor() {
    this.run();
  }

  protected setSide(side: Side): void {
    if (side === this.side()) return;
    this.side.set(side);
    void this.router.navigate([], { queryParams: { side }, replaceUrl: true });
    this.run();
  }

  /** Amount with "Adv" for a party that is in advance. */
  protected signed(v: string): string {
    const n = Number(v);
    if (n === 0) return '—';
    const s = Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `${s} Adv` : s;
  }

  protected run(): void {
    this.loading.set(true);
    this.error.set(null);
    this.openId.set(null);
    this.accounts.outstanding({ side: this.side(), asOf: this.asOf }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.data.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected toggle(ledgerId: string): void {
    if (this.openId() === ledgerId) return this.openId.set(null);
    this.openId.set(ledgerId);
    this.bills.set(null);
    this.accounts.bills({ ledgerId, asOf: this.asOf }).subscribe({
      next: (res) => this.openId() === ledgerId && this.bills.set(res.success ? res.data : []),
      error: () => this.openId() === ledgerId && this.bills.set([]),
    });
  }

  protected exportCsv(): void {
    const d = this.data();
    if (!d) return;
    downloadCsv(`${d.side === 'PAYABLE' ? 'payables' : 'receivables'}-${d.asOf}`, [
      ['Party', 'Group', 'Open bills', ...this.buckets.map((b) => b.label), 'Overdue', 'On account (- = advance)', 'Total'],
      ...d.parties.map((p) => [p.name, p.groupName, p.billCount, ...this.buckets.map((b) => num(p.buckets[b.key])), num(p.overdue), num(p.onAccount), num(p.balance)]),
      [],
      ['Total', '', '', ...this.buckets.map((b) => num(d.totals.buckets[b.key])), num(d.totals.overdue), num(d.totals.onAccount), num(d.totals.balance)],
    ]);
  }

  protected print(): void {
    window.print();
  }
}
