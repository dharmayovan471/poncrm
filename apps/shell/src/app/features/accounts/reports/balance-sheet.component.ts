import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { downloadCsv, num } from '../accounts-export';
import { AccAmountPipe } from '../accounts.pipes';
import type { BalanceSheet } from '../models/accounts.models';
import { AccountsService, todayIso } from '../services/accounts.service';

/**
 * Tally-style Balance Sheet: Capital & Liabilities (plus profit since the
 * books started) against Assets (plus closing stock from Inventory).
 */
@Component({
  selector: 'app-balance-sheet',
  imports: [DatePipe, NgTemplateOutlet, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe],
  template: `
    <ng-template #nodeRows let-nodes let-depth="depth">
      @for (n of nodes; track n.groupId) {
        <tr [class.font-medium]="depth === 0" [class.text-xs]="depth > 0">
          <td class="px-3" [class.pt-2]="depth === 0" [style.padding-left.rem]="0.75 + depth * 1">{{ n.name }}</td>
          <td class="px-3 text-right tabular-nums" [class.pt-2]="depth === 0">{{ signed(n.amount) }}</td>
        </tr>
        @if (expanded()) {
          <ng-container *ngTemplateOutlet="nodeRows; context: { $implicit: n.children, depth: depth + 1 }" />
          @for (l of n.ledgers; track l.ledgerId) {
            <tr class="text-xs text-gray-600 dark:text-gray-400">
              <td class="px-3" [style.padding-left.rem]="1.75 + depth * 1">
                <a [routerLink]="['/accounts/reports/ledger']" [queryParams]="{ ledgerId: l.ledgerId, from: bs()?.from, to: asOf }" class="hover:underline">{{ l.name }}</a>
              </td>
              <td class="px-3 text-right tabular-nums">{{ signed(l.amount) }}</td>
            </tr>
          }
        }
      }
    </ng-template>

    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Balance Sheet' }]" />
      <h1 class="text-page-title">Balance Sheet</h1>
      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-4 print:hidden dark:bg-gray-900">
        <div><label class="form-label" for="bsAsOf">As on</label><input id="bsAsOf" type="date" class="form-input form-input-sm" [(ngModel)]="asOf" /></div>
        <button type="button" class="btn-primary btn-sm" (click)="run()">Show</button>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" [ngModel]="expanded()" (ngModelChange)="expanded.set($event)" /> Show ledgers</label>
        <button type="button" class="btn-secondary btn-sm" (click)="print()"><mat-icon>print</mat-icon> Print</button>
        <button type="button" class="btn-secondary btn-sm" (click)="exportCsv()"><mat-icon>download</mat-icon> Export</button>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (bs(); as b) {
        @if (b.warnings.grnsNotInvoiced || b.warnings.deliveriesNotInvoiced || b.warnings.unpostedDocuments) {
          <div class="theme-card flex flex-col gap-1 border-l-4 border-amber-500 bg-white p-3 text-sm dark:bg-gray-900">
            <span class="flex items-center gap-2 font-medium"><mat-icon class="text-amber-600">warning</mat-icon> Figures may be incomplete:</span>
            @if (b.warnings.grnsNotInvoiced) { <span>· {{ b.warnings.grnsNotInvoiced }} goods receipt(s) not yet invoiced. <a routerLink="/purchase/invoices" class="text-accent hover:underline">Purchase invoices</a></span> }
            @if (b.warnings.deliveriesNotInvoiced) { <span>· {{ b.warnings.deliveriesNotInvoiced }} delivery(ies) not yet invoiced. <a routerLink="/sales/invoices" class="text-accent hover:underline">Sales invoices</a></span> }
            @if (b.warnings.unpostedDocuments) { <span>· {{ b.warnings.unpostedDocuments }} document(s) not posted to the books. <a routerLink="/accounts/unposted" class="text-accent hover:underline">See why</a></span> }
          </div>
        }

        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="border-b border-gray-100 p-3 text-center dark:border-gray-800">
            <div class="font-semibold">Balance Sheet</div>
            <div class="text-xs text-gray-500">as on {{ b.asOf | date: 'dd MMM yyyy' }}</div>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2">
            <table class="w-full self-start text-sm md:border-r md:border-gray-100 md:dark:border-gray-800">
              <thead><tr class="bg-gray-50 text-xs uppercase text-gray-500 dark:bg-gray-800"><th class="px-3 py-2 text-left font-medium">Capital &amp; Liabilities</th><th class="px-3 py-2 text-right font-medium">₹</th></tr></thead>
              <tbody>
                <ng-container *ngTemplateOutlet="nodeRows; context: { $implicit: b.liabilities, depth: 0 }" />
                <tr class="font-medium">
                  <td class="px-3 pt-2"><a routerLink="/accounts/reports/profit-loss" class="hover:underline">Profit &amp; Loss A/c</a><span class="block text-xs font-normal text-gray-500">{{ +b.netProfit >= 0 ? 'Net profit' : 'Net loss' }} since {{ b.from | date: 'dd MMM yyyy' }}</span></td>
                  <td class="px-3 pt-2 text-right tabular-nums" [class.text-red-600]="+b.netProfit < 0">{{ signed(b.netProfit) }}</td>
                </tr>
                @if (+b.difference > 0) {
                  <tr class="font-medium text-amber-700"><td class="px-3 pt-2">Difference in opening balances</td><td class="px-3 pt-2 text-right tabular-nums">{{ b.difference | accAmount: false }}</td></tr>
                }
              </tbody>
              <tfoot><tr class="border-t-2 border-gray-200 font-semibold dark:border-gray-700"><td class="px-3 py-2">Total</td><td class="px-3 py-2 text-right tabular-nums">{{ b.totalLiabilities | accAmount: false }}</td></tr></tfoot>
            </table>
            <table class="w-full self-start text-sm">
              <thead><tr class="bg-gray-50 text-xs uppercase text-gray-500 dark:bg-gray-800"><th class="px-3 py-2 text-left font-medium">Assets</th><th class="px-3 py-2 text-right font-medium">₹</th></tr></thead>
              <tbody>
                <ng-container *ngTemplateOutlet="nodeRows; context: { $implicit: b.assets, depth: 0 }" />
                <tr class="font-medium">
                  <td class="px-3 pt-2">Closing Stock<span class="block text-xs font-normal text-gray-500">From Inventory, at weighted-average cost</span></td>
                  <td class="px-3 pt-2 text-right tabular-nums">{{ b.closingStock | accAmount: false }}</td>
                </tr>
                @if (+b.difference < 0) {
                  <tr class="font-medium text-amber-700"><td class="px-3 pt-2">Difference in opening balances</td><td class="px-3 pt-2 text-right tabular-nums">{{ b.difference | accAmount: false }}</td></tr>
                }
              </tbody>
              <tfoot><tr class="border-t-2 border-gray-200 font-semibold dark:border-gray-700"><td class="px-3 py-2">Total</td><td class="px-3 py-2 text-right tabular-nums">{{ b.totalAssets | accAmount: false }}</td></tr></tfoot>
            </table>
          </div>
        </div>

        @if (+b.difference !== 0) {
          <div class="theme-card border-l-4 border-amber-500 bg-white p-3 text-sm dark:bg-gray-900">
            <p class="font-medium">The two sides differ by ₹{{ b.difference | accAmount: false }}.</p>
            <p class="text-gray-600 dark:text-gray-400">
              This comes from opening balances that do not balance. Stock that was in hand when the books started
              (₹{{ b.openingStock | accAmount: false }}) also counts here unless it is included in Capital.
              Fix it in <a routerLink="/accounts/opening-balances" class="text-accent hover:underline">Opening Balances</a>, usually by adjusting the Capital account.
            </p>
          </div>
        }
      }
    </div>
  `,
})
export class BalanceSheetComponent {
  private readonly accounts = inject(AccountsService);
  protected asOf = todayIso();
  protected readonly bs = signal<BalanceSheet | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly expanded = signal(true);

  constructor() {
    this.run();
  }

  /** Negative figures (an overdrawn bank in assets, input GST under liabilities) print in brackets. */
  protected signed(v: string): string {
    const n = Number(v);
    const s = Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `(${s})` : s;
  }

  protected run(): void {
    this.loading.set(true);
    this.error.set(null);
    this.accounts.balanceSheet(this.asOf).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.bs.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected exportCsv(): void {
    const b = this.bs();
    if (!b) return;
    const rows: Array<Array<string | number>> = [[`Balance Sheet as on ${b.asOf}`], ['Side', 'Group', 'Ledger', 'Amount']];
    const walk = (side: string, nodes: BalanceSheet['assets'], path: string) => {
      for (const n of nodes) {
        const g = path ? `${path} > ${n.name}` : n.name;
        for (const l of n.ledgers) rows.push([side, g, l.name, num(l.amount)]);
        walk(side, n.children, g);
      }
    };
    walk('Capital & Liabilities', b.liabilities, '');
    rows.push(['Capital & Liabilities', 'Profit & Loss A/c', '', num(b.netProfit)]);
    walk('Assets', b.assets, '');
    rows.push(['Assets', 'Closing Stock', '', num(b.closingStock)]);
    if (num(b.difference) !== 0) rows.push(['Difference in opening balances', '', '', num(b.difference)]);
    rows.push([], ['Total Capital & Liabilities', '', '', num(b.totalLiabilities)], ['Total Assets', '', '', num(b.totalAssets)]);
    downloadCsv(`balance-sheet-${b.asOf}`, rows);
  }

  protected print(): void {
    window.print();
  }
}
