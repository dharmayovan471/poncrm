import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { ACC_VOUCHER_TYPE_LABELS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { downloadCsv, num } from '../accounts-export';
import type { GstDoc, GstSummary } from '../models/accounts.models';
import { AccountsService, monthStartIso, todayIso } from '../services/accounts.service';

/** Output GST (sales) against input GST (purchases, expenses) for a period, from the books. */
@Component({
  selector: 'app-gst-summary',
  imports: [DatePipe, NgTemplateOutlet, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent],
  template: `
    <ng-template #docTable let-docs>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
            <tr>
              <th class="px-3 py-2 font-medium">Date</th><th class="px-3 py-2 font-medium">Document</th><th class="px-3 py-2 font-medium">Party</th><th class="px-3 py-2 font-medium">GSTIN</th>
              <th class="px-3 py-2 text-right font-medium">Taxable</th><th class="px-3 py-2 text-right font-medium">CGST</th><th class="px-3 py-2 text-right font-medium">SGST</th><th class="px-3 py-2 text-right font-medium">IGST</th><th class="px-3 py-2 text-right font-medium">Total tax</th>
            </tr>
          </thead>
          <tbody>
            @for (d of docs; track d.voucherId) {
              <tr class="border-t border-gray-100 dark:border-gray-800">
                <td class="px-3 py-1.5 whitespace-nowrap">{{ d.voucherDate | date: 'dd MMM yy' }}</td>
                <td class="px-3 py-1.5">{{ d.documentNumber }}<span class="block text-xs text-gray-500">{{ typeLabel(d.voucherType) }} · <a [routerLink]="['/accounts/vouchers', d.voucherId, 'print']" class="hover:underline">{{ d.voucherNumber }}</a></span></td>
                <td class="px-3 py-1.5">{{ d.partyName || '—' }}</td>
                <td class="px-3 py-1.5 font-mono text-xs">{{ d.gstin || '—' }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ signed(d.taxable) }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ signed(d.cgst) }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ signed(d.sgst) }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ signed(d.igst) }}</td>
                <td class="px-3 py-1.5 text-right font-medium tabular-nums">{{ signed(d.totalTax) }}</td>
              </tr>
            } @empty {
              <tr><td colspan="9" class="px-3 py-6 text-center text-gray-500">None in this period.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </ng-template>

    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'GST Summary' }]" />
      <h1 class="text-page-title">GST Summary</h1>
      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-4 print:hidden dark:bg-gray-900">
        <div><label class="form-label" for="gFrom">From</label><input id="gFrom" type="date" class="form-input form-input-sm" [(ngModel)]="from" /></div>
        <div><label class="form-label" for="gTo">To</label><input id="gTo" type="date" class="form-input form-input-sm" [(ngModel)]="to" /></div>
        <button type="button" class="btn-primary btn-sm" (click)="run()">Show</button>
        <button type="button" class="btn-secondary btn-sm" (click)="print()"><mat-icon>print</mat-icon> Print</button>
        <button type="button" class="btn-secondary btn-sm" (click)="exportCsv()"><mat-icon>download</mat-icon> Export</button>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (g(); as s) {
        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <table class="w-full text-sm">
            <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
              <tr><th class="px-3 py-2 font-medium"></th><th class="px-3 py-2 text-right font-medium">CGST</th><th class="px-3 py-2 text-right font-medium">SGST</th><th class="px-3 py-2 text-right font-medium">IGST</th><th class="px-3 py-2 text-right font-medium">Cess</th><th class="px-3 py-2 text-right font-medium">Total (₹)</th></tr>
            </thead>
            <tbody>
              <tr class="border-t border-gray-100 dark:border-gray-800"><td class="px-3 py-2 font-medium">Output GST (on sales)</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.output.cgst) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.output.sgst) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.output.igst) }}</td><td class="px-3 py-2 text-right">—</td><td class="px-3 py-2 text-right font-medium tabular-nums">{{ signed(s.output.total) }}</td></tr>
              <tr class="border-t border-gray-100 dark:border-gray-800"><td class="px-3 py-2 font-medium">Input GST (purchases &amp; expenses)</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.input.cgst) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.input.sgst) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.input.igst) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.input.cess) }}</td><td class="px-3 py-2 text-right font-medium tabular-nums">{{ signed(s.input.total) }}</td></tr>
              <tr class="border-t-2 border-gray-200 font-semibold dark:border-gray-700">
                <td class="px-3 py-2">{{ +s.net.total >= 0 ? 'Net GST payable' : 'Net input credit (carry forward)' }}</td>
                <td class="px-3 py-2 text-right tabular-nums">{{ signed(s.net.cgst) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.net.sgst) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ signed(s.net.igst) }}</td><td></td>
                <td class="px-3 py-2 text-right tabular-nums" [class.text-green-700]="+s.net.total < 0">{{ signed(s.net.total) }}</td>
              </tr>
            </tbody>
          </table>
          <p class="border-t border-gray-100 px-3 py-2 text-xs text-gray-500 dark:border-gray-800">
            Head-wise difference before the GST set-off order (IGST credit first against IGST, then CGST and SGST). Use it to cross-check with the GST portal; credit and debit notes are already netted in.
          </p>
        </div>

        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="border-b border-gray-100 px-3 py-2 text-sm font-semibold dark:border-gray-800">By voucher type</div>
          <table class="w-full text-sm">
            <thead class="text-left text-xs uppercase tracking-wide text-gray-500"><tr><th class="px-3 py-2 font-medium">Type</th><th class="px-3 py-2 text-right font-medium">Count</th><th class="px-3 py-2 text-right font-medium">Taxable</th><th class="px-3 py-2 text-right font-medium">CGST</th><th class="px-3 py-2 text-right font-medium">SGST</th><th class="px-3 py-2 text-right font-medium">IGST</th></tr></thead>
            <tbody>
              @for (t of s.byType; track t.direction + t.voucherType) {
                <tr class="border-t border-gray-100 dark:border-gray-800">
                  <td class="px-3 py-1.5">{{ typeLabel(t.voucherType) }} <span class="text-xs text-gray-500">({{ t.direction === 'OUTWARD' ? 'outward' : 'inward' }})</span></td>
                  <td class="px-3 py-1.5 text-right tabular-nums">{{ t.count }}</td>
                  <td class="px-3 py-1.5 text-right tabular-nums">{{ signed(t.taxable) }}</td>
                  <td class="px-3 py-1.5 text-right tabular-nums">{{ signed(t.cgst) }}</td>
                  <td class="px-3 py-1.5 text-right tabular-nums">{{ signed(t.sgst) }}</td>
                  <td class="px-3 py-1.5 text-right tabular-nums">{{ signed(t.igst) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="px-3 py-6 text-center text-gray-500">No GST entries in this period.</td></tr>
              }
            </tbody>
          </table>
        </div>

        <div class="flex gap-1 self-start rounded-lg bg-gray-100 p-1 text-sm print:hidden dark:bg-gray-800">
          <button type="button" class="rounded-md px-3 py-1.5" [class]="tab() === 'out' ? 'bg-white font-semibold shadow-sm dark:bg-gray-900' : 'text-gray-600 dark:text-gray-400'" (click)="tab.set('out')">Outward ({{ s.outward.length }})</button>
          <button type="button" class="rounded-md px-3 py-1.5" [class]="tab() === 'in' ? 'bg-white font-semibold shadow-sm dark:bg-gray-900' : 'text-gray-600 dark:text-gray-400'" (click)="tab.set('in')">Inward ({{ s.inward.length }})</button>
        </div>
        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <ng-container *ngTemplateOutlet="docTable; context: { $implicit: tab() === 'out' ? s.outward : s.inward }" />
        </div>
      }
    </div>
  `,
})
export class GstSummaryComponent {
  private readonly accounts = inject(AccountsService);
  protected from = monthStartIso();
  protected to = todayIso();
  protected readonly g = signal<GstSummary | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly tab = signal<'out' | 'in'>('out');

  constructor() {
    this.run();
  }

  protected typeLabel(t: string): string {
    return ACC_VOUCHER_TYPE_LABELS[t as keyof typeof ACC_VOUCHER_TYPE_LABELS] ?? t;
  }

  /** Reductions (credit/debit notes, input credit balance) print in brackets. */
  protected signed(v: string): string {
    const n = Number(v);
    if (n === 0) return '—';
    const s = Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `(${s})` : s;
  }

  protected run(): void {
    this.loading.set(true);
    this.error.set(null);
    this.accounts.gstSummary({ from: this.from, to: this.to }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.g.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected exportCsv(): void {
    const s = this.g();
    if (!s) return;
    const doc = (dir: string, d: GstDoc) => [dir, d.voucherDate, this.typeLabel(d.voucherType), d.documentNumber, d.voucherNumber, d.partyName, d.gstin, num(d.taxable), num(d.cgst), num(d.sgst), num(d.igst), num(d.cess), num(d.totalTax)];
    downloadCsv(`gst-summary-${s.from}-to-${s.to}`, [
      ['', 'CGST', 'SGST', 'IGST', 'Cess', 'Total'],
      ['Output GST', num(s.output.cgst), num(s.output.sgst), num(s.output.igst), 0, num(s.output.total)],
      ['Input GST', num(s.input.cgst), num(s.input.sgst), num(s.input.igst), num(s.input.cess), num(s.input.total)],
      ['Net', num(s.net.cgst), num(s.net.sgst), num(s.net.igst), '', num(s.net.total)],
      [],
      ['Direction', 'Date', 'Type', 'Document', 'Voucher', 'Party', 'GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST', 'Cess', 'Total tax'],
      ...s.outward.map((d) => doc('Outward', d)),
      ...s.inward.map((d) => doc('Inward', d)),
    ]);
  }

  protected print(): void {
    window.print();
  }
}
