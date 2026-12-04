import { Component, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../core/api/api-error.util';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { BreadcrumbComponent } from '../../shared/components/breadcrumb/breadcrumb.component';
import { AccAmountPipe, DrCrPipe } from './accounts.pipes';
import type { AccSummary } from './models/accounts.models';
import { AccountsService } from './services/accounts.service';

/** Accounts home: where the money is, this month at a glance, and what needs attention. */
@Component({
  selector: 'app-accounts-home',
  imports: [MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe, DrCrPipe, HasPermissionDirective],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts' }]" />
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-page-title">Accounts</h1>
          <p class="text-sm text-gray-500 dark:text-gray-400">Purchase and Sales post here automatically. Record expenses, payments and receipts here.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <a *appHasPermission="perms.EXPENSE_CREATE" routerLink="/accounts/expenses/new" class="btn-primary"><mat-icon>add</mat-icon> New Expense</a>
          <a *appHasPermission="perms.VOUCHER_CREATE" routerLink="/accounts/vouchers/new/payment" class="btn-secondary"><mat-icon>north_east</mat-icon> Payment</a>
          <a *appHasPermission="perms.VOUCHER_CREATE" routerLink="/accounts/vouchers/new/receipt" class="btn-secondary"><mat-icon>south_west</mat-icon> Receipt</a>
          <a routerLink="/accounts/reports/profit-loss" class="btn-secondary"><mat-icon>insights</mat-icon> Profit &amp; Loss</a>
        </div>
      </div>

      @if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (!summary()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else {
        @let s = summary()!;
        @if (s.unpostedDocuments > 0) {
          <a routerLink="/accounts/unposted" class="theme-card flex items-center gap-3 border-l-4 border-amber-500 bg-white p-4 text-sm dark:bg-gray-900">
            <mat-icon class="text-amber-600">warning</mat-icon>
            <span><strong>{{ s.unpostedDocuments }}</strong> document(s) could not be posted to the books. Click to see why and re-post.</span>
          </a>
        }

        <div class="grid grid-cols-2 gap-3 md:grid-cols-5">
          @for (card of [
            { label: 'Sales this month', value: s.month.sales, icon: 'point_of_sale' },
            { label: 'Purchases this month', value: s.month.purchases, icon: 'shopping_cart' },
            { label: 'Expenses this month', value: s.month.expenses, icon: 'receipt_long' },
            { label: 'Receivable (customers)', value: s.receivable, icon: 'call_received', side: 'RECEIVABLE' },
            { label: 'Payable (suppliers)', value: s.payable, icon: 'call_made', side: 'PAYABLE' }
          ]; track card.label) {
            @if (card.side) {
              <a routerLink="/accounts/reports/outstanding" [queryParams]="{ side: card.side }" class="theme-card bg-white p-4 hover:border-[var(--app-accent)] dark:bg-gray-900" title="See bill-wise outstanding">
                <div class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400"><mat-icon class="text-[18px]">{{ card.icon }}</mat-icon>{{ card.label }}</div>
                <div class="mt-1 text-xl font-semibold tabular-nums">₹{{ card.value | accAmount: false }}</div>
              </a>
            } @else {
              <div class="theme-card bg-white p-4 dark:bg-gray-900">
                <div class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400"><mat-icon class="text-[18px]">{{ card.icon }}</mat-icon>{{ card.label }}</div>
                <div class="mt-1 text-xl font-semibold tabular-nums">₹{{ card.value | accAmount: false }}</div>
              </div>
            }
          }
        </div>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div class="theme-card bg-white p-5 dark:bg-gray-900 lg:col-span-1">
            <h2 class="text-section-heading mb-3">Cash &amp; Bank</h2>
            @if (s.cashAndBank.length === 0) {
              <p class="text-sm text-gray-500">No cash or bank ledgers.</p>
            }
            <ul class="flex flex-col divide-y divide-gray-100 dark:divide-gray-800">
              @for (m of s.cashAndBank; track m.id) {
                <li class="flex items-center justify-between py-2 text-sm">
                  <a [routerLink]="['/accounts/reports/cash-bank']" [queryParams]="{ ledgerId: m.id }" class="flex items-center gap-2 hover:underline">
                    <mat-icon class="text-[18px] text-gray-400">{{ m.kind === 'BANK' ? 'account_balance' : 'payments' }}</mat-icon>{{ m.name }}
                  </a>
                  <span class="tabular-nums font-medium">{{ m.balance | drCr }}</span>
                </li>
              }
            </ul>
            @if (!hasBank()) {
              <a *appHasPermission="perms.ACCOUNTS_MASTER_MANAGE" routerLink="/accounts/ledgers" [queryParams]="{ new: 'BANK' }" class="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
                <mat-icon class="text-[18px]">add</mat-icon> Add your bank account
              </a>
            }
          </div>

          <div class="theme-card bg-white p-5 dark:bg-gray-900 lg:col-span-2">
            <h2 class="text-section-heading mb-3">Go to</h2>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
              @for (link of links; track link.route) {
                <a [routerLink]="link.route" class="flex items-start gap-2 rounded-lg border border-gray-100 p-3 hover:border-[var(--app-accent)] dark:border-gray-800">
                  <mat-icon class="text-[20px] text-[var(--app-accent)]">{{ link.icon }}</mat-icon>
                  <span class="flex flex-col"><span class="text-sm font-medium">{{ link.label }}</span><span class="text-xs text-gray-500 dark:text-gray-400">{{ link.hint }}</span></span>
                </a>
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class AccountsHomeComponent {
  private readonly accounts = inject(AccountsService);
  protected readonly perms = PERMISSIONS;
  protected readonly summary = signal<AccSummary | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly links = [
    { label: 'Expenses', hint: 'EB, rent, tea, diesel...', icon: 'receipt_long', route: '/accounts/expenses' },
    { label: 'Day Book', hint: 'Every entry, by date', icon: 'menu_book', route: '/accounts/day-book' },
    { label: 'Ledger', hint: 'Statement of any account', icon: 'list_alt', route: '/accounts/reports/ledger' },
    { label: 'Cash / Bank Book', hint: 'Money in and out', icon: 'account_balance_wallet', route: '/accounts/reports/cash-bank' },
    { label: 'Trial Balance', hint: 'All balances, Dr = Cr', icon: 'balance', route: '/accounts/reports/trial-balance' },
    { label: 'Profit & Loss', hint: 'Gross and net profit', icon: 'insights', route: '/accounts/reports/profit-loss' },
    { label: 'Balance Sheet', hint: 'Assets vs capital & liabilities', icon: 'account_balance', route: '/accounts/reports/balance-sheet' },
    { label: 'Outstanding', hint: 'Who owes what, bill-wise', icon: 'pending_actions', route: '/accounts/reports/outstanding' },
    { label: 'GST Summary', hint: 'Output vs input GST', icon: 'percent', route: '/accounts/reports/gst' },
    { label: 'TDS', hint: 'Deducted and pending', icon: 'request_quote', route: '/accounts/reports/tds' },
    { label: 'Bank Reconciliation', hint: 'Books vs bank statement', icon: 'fact_check', route: '/accounts/bank-reco' },
    { label: 'Ledgers', hint: 'Banks, parties, expense heads', icon: 'account_tree', route: '/accounts/ledgers' },
    { label: 'Opening Balances', hint: 'Starting figures', icon: 'first_page', route: '/accounts/opening-balances' },
    { label: 'Settings', hint: 'Books start date, default bank', icon: 'tune', route: '/accounts/settings' },
  ];

  constructor() {
    this.accounts.summary().subscribe({
      next: (res) => (res.success ? this.summary.set(res.data) : this.error.set(res.error.message)),
      error: (err: unknown) => this.error.set(extractApiError(err).message),
    });
  }

  protected hasBank(): boolean {
    return (this.summary()?.cashAndBank ?? []).some((m) => m.kind === 'BANK');
  }
}
