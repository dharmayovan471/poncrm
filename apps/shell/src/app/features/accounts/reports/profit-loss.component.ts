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
import type { ProfitLoss } from '../models/accounts.models';
import { AccountsService, currentFinancialYear, todayIso } from '../services/accounts.service';

/**
 * Tally-style Profit & Loss: the Trading account (stock, purchases, direct
 * costs against sales) gives gross profit, then indirect expenses and incomes
 * give net profit. Stock values come from Inventory at weighted-average cost.
 */
@Component({
  selector: 'app-profit-loss',
  imports: [DatePipe, NgTemplateOutlet, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe],
  template: `
    <ng-template #sectionRows let-sections>
      @for (s of sections; track s.groupName) {
        <tr class="font-medium"><td class="px-3 pt-2">{{ s.groupName }}</td><td class="px-3 pt-2 text-right tabular-nums">{{ s.amount | accAmount: false }}</td></tr>
        @for (l of s.ledgers; track l.ledgerId) {
          <tr class="text-xs text-gray-600 dark:text-gray-400">
            <td class="px-3 pl-7"><a [routerLink]="['/accounts/reports/ledger']" [queryParams]="{ ledgerId: l.ledgerId, from: from, to: to }" class="hover:underline">{{ l.name }}</a></td>
            <td class="px-3 text-right tabular-nums">{{ l.amount | accAmount: false }}</td>
          </tr>
        }
      }
    </ng-template>

    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Profit & Loss' }]" />
      <h1 class="text-page-title">Profit &amp; Loss</h1>
      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-4 print:hidden dark:bg-gray-900">
        <div><label class="form-label" for="plFrom">From</label><input id="plFrom" type="date" class="form-input form-input-sm" [(ngModel)]="from" /></div>
        <div><label class="form-label" for="plTo">To</label><input id="plTo" type="date" class="form-input form-input-sm" [(ngModel)]="to" /></div>
        <button type="button" class="btn-primary btn-sm" (click)="run()">Show</button>
        <button type="button" class="btn-secondary btn-sm" (click)="print()"><mat-icon>print</mat-icon> Print</button>
        <button type="button" class="btn-secondary btn-sm" (click)="exportCsv()"><mat-icon>download</mat-icon> Export</button>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (pl(); as p) {
        @if (p.warnings.grnsNotInvoiced || p.warnings.deliveriesNotInvoiced || p.warnings.unpostedDocuments) {
          <div class="theme-card flex flex-col gap-1 border-l-4 border-amber-500 bg-white p-3 text-sm dark:bg-gray-900">
            <span class="flex items-center gap-2 font-medium"><mat-icon class="text-amber-600">warning</mat-icon> This profit may be incomplete:</span>
            @if (p.warnings.grnsNotInvoiced) { <span>· {{ p.warnings.grnsNotInvoiced }} goods receipt(s) not yet invoiced (stock counted, purchase not booked). <a routerLink="/purchase/invoices" class="text-accent hover:underline">Purchase invoices</a></span> }
            @if (p.warnings.deliveriesNotInvoiced) { <span>· {{ p.warnings.deliveriesNotInvoiced }} delivery(ies) not yet invoiced (stock gone, sale not booked). <a routerLink="/sales/invoices" class="text-accent hover:underline">Sales invoices</a></span> }
            @if (p.warnings.unpostedDocuments) { <span>· {{ p.warnings.unpostedDocuments }} document(s) not posted to the books. <a routerLink="/accounts/unposted" class="text-accent hover:underline">See why</a></span> }
          </div>
        }

        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="border-b border-gray-100 p-3 text-center dark:border-gray-800">
            <div class="font-semibold">Trading and Profit &amp; Loss Account</div>
            <div class="text-xs text-gray-500">{{ p.from | date: 'dd MMM yyyy' }} to {{ p.to | date: 'dd MMM yyyy' }}</div>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2">
            <!-- Dr side -->
            <table class="w-full self-start text-sm md:border-r md:border-gray-100 md:dark:border-gray-800">
              <thead><tr class="bg-gray-50 text-xs uppercase text-gray-500 dark:bg-gray-800"><th class="px-3 py-2 text-left font-medium">Particulars (Dr)</th><th class="px-3 py-2 text-right font-medium">₹</th></tr></thead>
              <tbody>
                <tr class="font-medium"><td class="px-3 pt-2">Opening Stock</td><td class="px-3 pt-2 text-right tabular-nums">{{ p.trading.openingStock | accAmount: false }}</td></tr>
                <ng-container *ngTemplateOutlet="sectionRows; context: { $implicit: p.trading.directExpenses }" />
                @if (+p.trading.grossProfit >= 0) {
                  <tr class="font-semibold text-green-700"><td class="px-3 py-2">Gross Profit c/o</td><td class="px-3 py-2 text-right tabular-nums">{{ p.trading.grossProfit | accAmount: false }}</td></tr>
                }
                <tr><td colspan="2" class="border-t border-gray-200 dark:border-gray-700"></td></tr>
                @if (+p.trading.grossProfit < 0) {
                  <tr class="font-semibold text-red-600"><td class="px-3 py-2">Gross Loss b/f</td><td class="px-3 py-2 text-right tabular-nums">{{ p.trading.grossProfit | accAmount: false }}</td></tr>
                }
                <ng-container *ngTemplateOutlet="sectionRows; context: { $implicit: p.profitAndLoss.indirectExpenses }" />
                @if (+p.profitAndLoss.netProfit >= 0) {
                  <tr class="font-semibold text-green-700"><td class="px-3 py-2">Net Profit</td><td class="px-3 py-2 text-right tabular-nums">{{ p.profitAndLoss.netProfit | accAmount: false }}</td></tr>
                }
              </tbody>
            </table>
            <!-- Cr side -->
            <table class="w-full self-start text-sm">
              <thead><tr class="bg-gray-50 text-xs uppercase text-gray-500 dark:bg-gray-800"><th class="px-3 py-2 text-left font-medium">Particulars (Cr)</th><th class="px-3 py-2 text-right font-medium">₹</th></tr></thead>
              <tbody>
                <ng-container *ngTemplateOutlet="sectionRows; context: { $implicit: p.trading.directIncomes }" />
                <tr class="font-medium"><td class="px-3 pt-2">Closing Stock</td><td class="px-3 pt-2 text-right tabular-nums">{{ p.trading.closingStock | accAmount: false }}</td></tr>
                @if (+p.trading.grossProfit < 0) {
                  <tr class="font-semibold text-red-600"><td class="px-3 py-2">Gross Loss c/o</td><td class="px-3 py-2 text-right tabular-nums">{{ p.trading.grossProfit | accAmount: false }}</td></tr>
                }
                <tr><td colspan="2" class="border-t border-gray-200 dark:border-gray-700"></td></tr>
                @if (+p.trading.grossProfit >= 0) {
                  <tr class="font-semibold text-green-700"><td class="px-3 py-2">Gross Profit b/f</td><td class="px-3 py-2 text-right tabular-nums">{{ p.trading.grossProfit | accAmount: false }}</td></tr>
                }
                <ng-container *ngTemplateOutlet="sectionRows; context: { $implicit: p.profitAndLoss.indirectIncomes }" />
                @if (+p.profitAndLoss.netProfit < 0) {
                  <tr class="font-semibold text-red-600"><td class="px-3 py-2">Net Loss</td><td class="px-3 py-2 text-right tabular-nums">{{ p.profitAndLoss.netProfit | accAmount: false }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          <div class="flex flex-wrap justify-center gap-8 border-t border-gray-100 p-4 text-base dark:border-gray-800">
            <span>Gross {{ +p.trading.grossProfit >= 0 ? 'Profit' : 'Loss' }}: <strong class="tabular-nums" [class.text-green-700]="+p.trading.grossProfit >= 0" [class.text-red-600]="+p.trading.grossProfit < 0">₹{{ p.trading.grossProfit | accAmount: false }}</strong></span>
            <span>Net {{ +p.profitAndLoss.netProfit >= 0 ? 'Profit' : 'Loss' }}: <strong class="tabular-nums" [class.text-green-700]="+p.profitAndLoss.netProfit >= 0" [class.text-red-600]="+p.profitAndLoss.netProfit < 0">₹{{ p.profitAndLoss.netProfit | accAmount: false }}</strong></span>
          </div>
        </div>
      }
    </div>
  `,
})
export class ProfitLossComponent {
  private readonly accounts = inject(AccountsService);
  protected from = currentFinancialYear().from;
  protected to = todayIso();
  protected readonly pl = signal<ProfitLoss | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.run();
  }

  protected run(): void {
    this.loading.set(true);
    this.error.set(null);
    this.accounts.profitLoss({ from: this.from, to: this.to }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.pl.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected exportCsv(): void {
    const p = this.pl();
    if (!p) return;
    const rows: Array<Array<string | number>> = [[`Profit & Loss ${p.from} to ${p.to}`], ['Section', 'Group', 'Ledger', 'Amount']];
    const add = (section: string, list: Array<{ groupName: string; ledgers: Array<{ name: string; amount: string }> }>) => {
      for (const s of list) for (const l of s.ledgers) rows.push([section, s.groupName, l.name, num(l.amount)]);
    };
    rows.push(['Trading', 'Opening Stock', '', num(p.trading.openingStock)]);
    add('Trading - direct expenses', p.trading.directExpenses);
    add('Trading - direct incomes', p.trading.directIncomes);
    rows.push(['Trading', 'Closing Stock', '', num(p.trading.closingStock)], ['Trading', 'Gross Profit', '', num(p.trading.grossProfit)]);
    add('P&L - indirect expenses', p.profitAndLoss.indirectExpenses);
    add('P&L - indirect incomes', p.profitAndLoss.indirectIncomes);
    rows.push(['P&L', 'Net Profit', '', num(p.profitAndLoss.netProfit)]);
    downloadCsv(`profit-loss-${p.from}-to-${p.to}`, rows);
  }

  protected print(): void {
    window.print();
  }
}
