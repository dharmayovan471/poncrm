import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ACC_SOURCE_TYPE_LABELS, ACC_VOUCHER_TYPES, ACC_VOUCHER_TYPE_LABELS, type AccSourceType } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { AccAmountPipe } from '../accounts.pipes';
import type { DayBook, VoucherDetail } from '../models/accounts.models';
import { AccountsService, monthStartIso, todayIso } from '../services/accounts.service';

/** Every voucher in a period. Click one to see its debit and credit lines. */
@Component({
  selector: 'app-day-book',
  imports: [DatePipe, FormsModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AccAmountPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Day Book' }]" />
      <h1 class="text-page-title">Day Book</h1>

      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-4 print:hidden dark:bg-gray-900">
        <div><label class="form-label" for="dbFrom">From</label><input id="dbFrom" type="date" class="form-input form-input-sm" [(ngModel)]="from" /></div>
        <div><label class="form-label" for="dbTo">To</label><input id="dbTo" type="date" class="form-input form-input-sm" [(ngModel)]="to" /></div>
        <div>
          <label class="form-label" for="dbType">Voucher type</label>
          <select id="dbType" class="form-input form-input-sm" [(ngModel)]="voucherType">
            <option value="">All</option>
            @for (t of types; track t) { <option [value]="t">{{ typeLabel(t) }}</option> }
          </select>
        </div>
        <button type="button" class="btn-primary btn-sm" (click)="run()">Show</button>
        <button type="button" class="btn-secondary btn-sm" (click)="print()"><mat-icon>print</mat-icon> Print</button>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (book(); as b) {
        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                <tr><th class="px-3 py-2 font-medium">Date</th><th class="px-3 py-2 font-medium">Voucher</th><th class="px-3 py-2 font-medium">Party / Narration</th><th class="px-3 py-2 font-medium">From</th><th class="px-3 py-2 text-right font-medium">Amount (₹)</th></tr>
              </thead>
              <tbody>
                @for (v of b.vouchers; track v.id) {
                  <tr class="cursor-pointer border-t border-gray-100 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800/40" [class.opacity-50]="v.status === 'CANCELLED'" (click)="toggle(v.id)">
                    <td class="px-3 py-2 whitespace-nowrap">{{ v.voucherDate | date: 'dd MMM yyyy' }}</td>
                    <td class="px-3 py-2 whitespace-nowrap">{{ typeLabel(v.voucherType) }}<span class="block font-mono text-xs text-gray-500">{{ v.voucherNumber }}</span></td>
                    <td class="px-3 py-2">{{ v.partyName || '' }}<span class="block text-xs text-gray-500">{{ v.narration }}</span></td>
                    <td class="px-3 py-2 text-xs">{{ v.sourceType ? sourceLabel(v.sourceType) : 'Accounts' }}@if (v.status === 'CANCELLED') { <span class="block font-semibold text-red-600">CANCELLED</span> }</td>
                    <td class="px-3 py-2 text-right font-medium tabular-nums">{{ v.amount | accAmount: false }}</td>
                  </tr>
                  @if (openId() === v.id) {
                    <tr class="bg-gray-50 dark:bg-gray-800/40">
                      <td></td>
                      <td colspan="4" class="px-3 py-2">
                        @if (detail(); as d) {
                          <table class="w-full text-xs">
                            <tr class="text-gray-500"><th class="py-1 text-left font-medium">Ledger</th><th class="py-1 text-right font-medium">Debit</th><th class="py-1 text-right font-medium">Credit</th></tr>
                            @for (l of d.lines; track l.id) {
                              <tr><td class="py-1">{{ l.ledgerName }}</td><td class="py-1 text-right tabular-nums">{{ l.debit | accAmount }}</td><td class="py-1 text-right tabular-nums">{{ l.credit | accAmount }}</td></tr>
                            }
                          </table>
                          @if (d.cancelReason) { <p class="mt-1 text-red-600">Cancelled: {{ d.cancelReason }}</p> }
                        } @else { <mat-spinner diameter="18" /> }
                      </td>
                    </tr>
                  }
                } @empty {
                  <tr><td colspan="5" class="px-3 py-10 text-center text-gray-500">No vouchers in this period.</td></tr>
                }
              </tbody>
              <tfoot><tr class="border-t-2 border-gray-200 font-semibold dark:border-gray-700"><td class="px-3 py-2" colspan="4">Total (posted)</td><td class="px-3 py-2 text-right tabular-nums">{{ b.total | accAmount: false }}</td></tr></tfoot>
            </table>
          </div>
        </div>
      }
    </div>
  `,
})
export class DayBookComponent {
  private readonly accounts = inject(AccountsService);
  protected readonly types = ACC_VOUCHER_TYPES;
  protected from = monthStartIso();
  protected to = todayIso();
  protected voucherType = '';
  protected readonly book = signal<DayBook | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly openId = signal<string | null>(null);
  protected readonly detail = signal<VoucherDetail | null>(null);

  constructor() {
    this.run();
  }

  protected typeLabel(t: string): string {
    return ACC_VOUCHER_TYPE_LABELS[t as keyof typeof ACC_VOUCHER_TYPE_LABELS] ?? t;
  }

  protected sourceLabel(t: string): string {
    return ACC_SOURCE_TYPE_LABELS[t as AccSourceType] ?? t;
  }

  protected run(): void {
    this.loading.set(true);
    this.error.set(null);
    this.openId.set(null);
    this.accounts.dayBook({ from: this.from, to: this.to, voucherType: this.voucherType || undefined }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.book.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected toggle(id: string): void {
    if (this.openId() === id) return this.openId.set(null);
    this.openId.set(id);
    this.detail.set(null);
    this.accounts.voucher(id).subscribe((res) => res.success && this.openId() === id && this.detail.set(res.data));
  }

  protected print(): void {
    window.print();
  }
}
