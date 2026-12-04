import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ACC_SOURCE_TYPE_LABELS, ACC_VOUCHER_TYPE_LABELS, amountInWords, type AccSourceType } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { AccAmountPipe } from '../accounts.pipes';
import type { VoucherPrintData } from '../models/accounts.models';
import { AccountsService } from '../services/accounts.service';

/** One voucher as a printable document (A5 landscape fits most; prints fine on A4). */
@Component({
  selector: 'app-voucher-print',
  imports: [DatePipe, MatIconModule, MatProgressSpinnerModule, RouterLink, AccAmountPipe],
  styles: `
    .sheet { max-width: 210mm; }
    @media print {
      @page { size: A4; margin: 12mm; }
      .sheet { max-width: none; box-shadow: none !important; border: 0 !important; padding: 0 !important; color: #000; background: #fff; font-size: 10pt; }
    }
  `,
  template: `
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-2 print:hidden">
        <a routerLink="/accounts/day-book" class="btn-secondary btn-sm"><mat-icon>arrow_back</mat-icon> Day Book</a>
        <button type="button" class="btn-primary btn-sm" [disabled]="!data()" (click)="print()"><mat-icon>print</mat-icon> Print</button>
      </div>

      @if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else if (data(); as d) {
        @let v = d.voucher;
        <div class="sheet mx-auto w-full rounded-lg border border-gray-200 bg-white p-8 text-gray-900 shadow-sm">
          <div class="flex items-start justify-between gap-4 border-b border-gray-300 pb-3">
            <div class="flex items-start gap-3">
              @if (d.company?.logoUrl) { <img [src]="d.company!.logoUrl" alt="" class="h-12 w-auto" /> }
              <div>
                <div class="text-lg font-bold">{{ d.company?.legalName || d.company?.companyName }}</div>
                <div class="text-xs text-gray-600">{{ address() }}</div>
                @if (d.company?.taxGstNumber) { <div class="text-xs text-gray-600">GSTIN: {{ d.company!.taxGstNumber }}</div> }
              </div>
            </div>
            <div class="text-right">
              <div class="text-base font-bold uppercase tracking-wide">{{ typeLabel(v.voucherType) }} Voucher</div>
              @if (v.status === 'CANCELLED') { <div class="text-sm font-bold text-red-600">CANCELLED</div> }
            </div>
          </div>

          <div class="mt-3 grid grid-cols-2 gap-2 text-sm">
            <div><span class="text-gray-500">No.:</span> <strong>{{ v.voucherNumber }}</strong></div>
            <div class="text-right"><span class="text-gray-500">Date:</span> <strong>{{ v.voucherDate | date: 'dd MMM yyyy' }}</strong></div>
            @if (v.partyName) { <div><span class="text-gray-500">Party:</span> {{ v.partyName }}</div> }
            @if (v.referenceNumber) { <div [class.text-right]="!!v.partyName"><span class="text-gray-500">Ref.:</span> {{ v.referenceNumber }}</div> }
            @if (v.sourceType) { <div class="col-span-2 text-xs text-gray-500">Posted from {{ sourceLabel(v.sourceType) }} {{ v.sourceNumber }}</div> }
          </div>

          <table class="mt-4 w-full border-collapse text-sm">
            <thead>
              <tr class="border-y border-gray-400 text-left">
                <th class="py-1.5 font-semibold">Particulars</th>
                <th class="w-32 py-1.5 text-right font-semibold">Debit (₹)</th>
                <th class="w-32 py-1.5 text-right font-semibold">Credit (₹)</th>
              </tr>
            </thead>
            <tbody>
              @for (l of v.lines; track l.id) {
                <tr class="border-b border-gray-100">
                  <td class="py-1.5">{{ l.ledgerName }}@if (l.narration) { <span class="block text-xs text-gray-500">{{ l.narration }}</span> }</td>
                  <td class="py-1.5 text-right tabular-nums">{{ l.debit | accAmount }}</td>
                  <td class="py-1.5 text-right tabular-nums">{{ l.credit | accAmount }}</td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr class="border-y border-gray-400 font-semibold">
                <td class="py-1.5">Total</td>
                <td class="py-1.5 text-right tabular-nums">{{ v.amount | accAmount: false }}</td>
                <td class="py-1.5 text-right tabular-nums">{{ v.amount | accAmount: false }}</td>
              </tr>
            </tfoot>
          </table>

          <p class="mt-3 text-sm"><span class="text-gray-500">Amount in words:</span> {{ words() }}</p>
          @if (v.settles.length) {
            <p class="mt-1 text-sm"><span class="text-gray-500">Against bills:</span>
              @for (a of v.settles; track a.billVoucherId; let last = $last) { {{ a.billNumber }} (₹{{ a.amount | accAmount: false }}){{ last ? '' : ', ' }} }
            </p>
          }
          @if (v.narration) { <p class="mt-1 text-sm"><span class="text-gray-500">Narration:</span> {{ v.narration }}</p> }
          @if (v.cancelReason) { <p class="mt-1 text-sm text-red-600">Cancelled: {{ v.cancelReason }}</p> }

          <div class="mt-14 grid grid-cols-3 gap-6 text-center text-xs">
            <div class="border-t border-gray-400 pt-1">Prepared by{{ d.preparedBy ? ': ' + d.preparedBy : '' }}</div>
            <div class="border-t border-gray-400 pt-1">Checked by</div>
            <div class="border-t border-gray-400 pt-1">{{ v.voucherType === 'RECEIPT' ? "Authorised signatory" : "Receiver's signature" }}</div>
          </div>
        </div>
      } @else {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      }
    </div>
  `,
})
export class VoucherPrintComponent {
  private readonly accounts = inject(AccountsService);
  protected readonly data = signal<VoucherPrintData | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly words = computed(() => (this.data() ? amountInWords(Number(this.data()!.voucher.amount)) : ''));
  protected readonly address = computed(() => {
    const c = this.data()?.company;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, c.city, c.state, c.postalCode].filter(Boolean).join(', ');
  });

  constructor() {
    const id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
    this.accounts.voucherPrint(id).subscribe({
      next: (res) => (res.success ? this.data.set(res.data) : this.error.set(res.error.message)),
      error: (err: unknown) => this.error.set(extractApiError(err).message),
    });
  }

  protected typeLabel(t: string): string {
    return ACC_VOUCHER_TYPE_LABELS[t as keyof typeof ACC_VOUCHER_TYPE_LABELS] ?? t;
  }

  protected sourceLabel(t: string): string {
    return ACC_SOURCE_TYPE_LABELS[t as AccSourceType] ?? t;
  }

  protected print(): void {
    window.print();
  }
}
