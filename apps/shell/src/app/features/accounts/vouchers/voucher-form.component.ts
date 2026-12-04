import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ACC_GST_RATES, ACC_VOUCHER_TYPE_LABELS, type AccManualVoucherType, type CreateVoucherBody } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { AccAmountPipe } from '../accounts.pipes';
import type { AccLedger, OpenBill } from '../models/accounts.models';
import { AccountsService, todayIso } from '../services/accounts.service';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** URL segment ↔ voucher type. */
const TYPES: Array<{ slug: string; type: AccManualVoucherType; hint: string }> = [
  { slug: 'payment', type: 'PAYMENT', hint: 'Money paid out from cash or bank: supplier advance, paying several bills at once, loan repayment...' },
  { slug: 'receipt', type: 'RECEIPT', hint: 'Money received into cash or bank: customer payment, advance, loan taken...' },
  { slug: 'contra', type: 'CONTRA', hint: 'Between your own cash and bank accounts: cash deposit, withdrawal, bank-to-bank transfer.' },
  { slug: 'journal', type: 'JOURNAL', hint: 'Adjustments that do not touch cash or bank: depreciation, provisions, corrections, transfers between parties.' },
  { slug: 'debit-note', type: 'DEBIT_NOTE', hint: 'Reduce what you owe a supplier: rate difference, shortage, discount or goods returned without a Purchase Return.' },
  { slug: 'credit-note', type: 'CREDIT_NOTE', hint: 'Reduce what a customer owes you: rate difference, discount or goods returned.' },
];

interface Row {
  ledgerId: string;
  debit: number;
  credit: number;
  /** TDS deducted on this payment/receipt line (payment: we deduct; receipt: the customer deducted). */
  tds: number;
  bills: OpenBill[] | null;
  alloc: Record<string, number>;
  showBills: boolean;
  loadingBills: boolean;
}

const newRow = (): Row => ({ ledgerId: '', debit: 0, credit: 0, tds: 0, bills: null, alloc: {}, showBills: false, loadingBills: false });

/** Payment, Receipt, Contra, Journal, Debit Note and Credit Note entry. */
@Component({
  selector: 'app-voucher-form',
  imports: [DatePipe, NgTemplateOutlet, FormsModule, MatIconModule, RouterLink, BreadcrumbComponent, AccAmountPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Day Book', route: '/accounts/day-book' }, { label: 'New ' + label() }]" />
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-page-title">New {{ label() }}</h1>
      </div>

      <div class="flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1 text-sm dark:bg-gray-800">
        @for (t of types; track t.slug) {
          <a [routerLink]="['/accounts/vouchers/new', t.slug]" class="rounded-md px-3 py-1.5"
             [class]="t.type === type() ? 'bg-white font-semibold shadow-sm dark:bg-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400'">{{ typeLabel(t.type) }}</a>
        }
      </div>
      <p class="text-sm text-gray-500">{{ hint() }}</p>

      <div class="theme-card grid grid-cols-1 gap-4 bg-white p-5 md:grid-cols-3 dark:bg-gray-900">
        <div><label class="form-label" for="vDate">Date<span class="form-required">*</span></label><input id="vDate" type="date" class="form-input" [(ngModel)]="date" (ngModelChange)="dateChanged()" /></div>
        <div><label class="form-label" for="vRef">Reference no.</label><input id="vRef" class="form-input" placeholder="Cheque / UTR / bill no." [(ngModel)]="referenceNumber" /></div>
        <div></div>

        @switch (type()) {
          @case ('CONTRA') {
            <div>
              <label class="form-label" for="cFrom">From (money goes out of)<span class="form-required">*</span></label>
              <select id="cFrom" class="form-input" [(ngModel)]="contraFrom">
                <option value="">Choose...</option>
                @for (l of moneyLedgers(); track l.id) { <option [value]="l.id">{{ l.name }}</option> }
              </select>
            </div>
            <div>
              <label class="form-label" for="cTo">To (money comes into)<span class="form-required">*</span></label>
              <select id="cTo" class="form-input" [(ngModel)]="contraTo">
                <option value="">Choose...</option>
                @for (l of moneyLedgers(); track l.id) { <option [value]="l.id">{{ l.name }}</option> }
              </select>
            </div>
            <div><label class="form-label" for="cAmt">Amount<span class="form-required">*</span></label><input id="cAmt" type="number" min="0" step="0.01" class="form-input" [(ngModel)]="contraAmount" /></div>
          }

          @case ('DEBIT_NOTE') { <ng-container *ngTemplateOutlet="noteForm" /> }
          @case ('CREDIT_NOTE') { <ng-container *ngTemplateOutlet="noteForm" /> }

          @default {
            @if (type() === 'PAYMENT' || type() === 'RECEIPT') {
              <div>
                <label class="form-label" for="vMoney">{{ type() === 'PAYMENT' ? 'Paid from' : 'Received into' }}<span class="form-required">*</span></label>
                <select id="vMoney" class="form-input" [(ngModel)]="moneyLedgerId">
                  @for (l of moneyLedgers(); track l.id) { <option [value]="l.id">{{ l.name }}</option> }
                </select>
              </div>
              <div class="md:col-span-2"></div>
            }

            <div class="md:col-span-3">
              <table class="w-full text-sm">
                <thead class="text-left text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th class="py-1 font-medium">{{ type() === 'PAYMENT' ? 'Paid to' : type() === 'RECEIPT' ? 'Received from' : 'Ledger' }}</th>
                    @if (type() === 'JOURNAL') {
                      <th class="w-36 py-1 text-right font-medium">Debit</th><th class="w-36 py-1 text-right font-medium">Credit</th>
                    } @else {
                      <th class="w-40 py-1 text-right font-medium">Amount</th>
                      <th class="w-32 py-1 text-right font-medium" title="Tax deducted at source on this line">TDS</th>
                    }
                    <th class="w-28"></th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of rows(); track $index; let i = $index) {
                    <tr class="border-t border-gray-100 dark:border-gray-800">
                      <td class="py-2 pr-2">
                        <select class="form-input" [(ngModel)]="r.ledgerId" (ngModelChange)="ledgerChanged(r)" [attr.aria-label]="'Ledger ' + (i + 1)">
                          <option value="">Choose ledger...</option>
                          @for (g of rowLedgerGroups(); track g.name) {
                            <optgroup [label]="g.name">
                              @for (l of g.ledgers; track l.id) { <option [value]="l.id">{{ l.name }}</option> }
                            </optgroup>
                          }
                        </select>
                      </td>
                      @if (type() === 'JOURNAL') {
                        <td class="py-2 pr-2"><input type="number" min="0" step="0.01" class="form-input text-right" [(ngModel)]="r.debit" (ngModelChange)="r.credit = 0" aria-label="Debit" /></td>
                        <td class="py-2 pr-2"><input type="number" min="0" step="0.01" class="form-input text-right" [(ngModel)]="r.credit" (ngModelChange)="r.debit = 0" aria-label="Credit" /></td>
                      } @else {
                        <td class="py-2 pr-2"><input type="number" min="0" step="0.01" class="form-input text-right" [ngModel]="rowAmount(r)" (ngModelChange)="setRowAmount(r, +$event || 0)" aria-label="Amount" /></td>
                        <td class="py-2 pr-2">
                          @if (billWise(r.ledgerId)) {
                            <input type="number" min="0" step="0.01" class="form-input text-right" [(ngModel)]="r.tds" aria-label="TDS amount" />
                          }
                        </td>
                      }
                      <td class="py-2 text-right whitespace-nowrap">
                        @if (billWise(r.ledgerId)) {
                          <button type="button" class="btn-secondary btn-sm" (click)="toggleBills(r)" title="Settle against bills">
                            <mat-icon>receipt</mat-icon> Bills
                          </button>
                        }
                        @if (rows().length > (type() === 'JOURNAL' ? 2 : 1)) {
                          <button type="button" class="ml-1 text-gray-400 hover:text-red-600" (click)="removeRow(i)" title="Remove line" aria-label="Remove line"><mat-icon>close</mat-icon></button>
                        }
                      </td>
                    </tr>
                    @if (r.showBills) {
                      <tr><td colspan="5" class="pb-3"><ng-container *ngTemplateOutlet="billsPanel; context: { $implicit: r }" /></td></tr>
                    }
                  }
                </tbody>
                <tfoot>
                  <tr class="border-t-2 border-gray-200 font-semibold dark:border-gray-700">
                    <td class="py-2"><button type="button" class="btn-secondary btn-sm" (click)="addRow()"><mat-icon>add</mat-icon> Add line</button></td>
                    @if (type() === 'JOURNAL') {
                      <td class="py-2 pr-2 text-right tabular-nums">{{ journalDr() | accAmount: false }}</td>
                      <td class="py-2 pr-2 text-right tabular-nums">{{ journalCr() | accAmount: false }}</td>
                      <td class="py-2 text-right text-xs" [class.text-red-600]="journalDr() !== journalCr()">
                        @if (journalDr() !== journalCr()) { Diff {{ journalDr() - journalCr() | accAmount: false }} } @else { Balanced }
                      </td>
                    } @else {
                      <td class="py-2 pr-2 text-right tabular-nums">₹{{ rowsTotal() | accAmount: false }}</td>
                      <td class="py-2 pr-2 text-right tabular-nums">{{ tdsTotal() | accAmount }}</td>
                      <td class="py-2 text-right text-xs font-normal">
                        @if (tdsTotal() > 0) { {{ type() === 'PAYMENT' ? 'Net paid' : 'Net received' }}: <strong class="tabular-nums">₹{{ rowsTotal() - tdsTotal() | accAmount: false }}</strong> }
                      </td>
                    }
                  </tr>
                </tfoot>
              </table>
            </div>
          }
        }

        <div class="md:col-span-3"><label class="form-label" for="vNarr">Narration</label><textarea id="vNarr" rows="2" class="form-input" [(ngModel)]="narration"></textarea></div>
      </div>

      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn-primary" [disabled]="busy()" (click)="save(false)">Save</button>
        <button type="button" class="btn-secondary" [disabled]="busy()" (click)="save(true)">Save &amp; New</button>
        <a routerLink="/accounts/day-book" class="btn-secondary">Cancel</a>
      </div>
    </div>

    <ng-template #noteForm>
      <div class="md:col-span-2">
        <label class="form-label" for="nParty">{{ type() === 'DEBIT_NOTE' ? 'Supplier / creditor' : 'Customer / debtor' }}<span class="form-required">*</span></label>
        <select id="nParty" class="form-input" [ngModel]="noteRow.ledgerId" (ngModelChange)="noteRow.ledgerId = $event; ledgerChanged(noteRow)">
          <option value="">Choose...</option>
          @for (l of noteParties(); track l.id) { <option [value]="l.id">{{ l.name }} ({{ l.groupName }})</option> }
        </select>
      </div>
      <div>
        <label class="form-label" for="nAgainst">Against ledger<span class="form-required">*</span></label>
        <select id="nAgainst" class="form-input" [(ngModel)]="noteAgainstId">
          @for (g of noteAgainstGroups(); track g.name) {
            <optgroup [label]="g.name">@for (l of g.ledgers; track l.id) { <option [value]="l.id">{{ l.name }}</option> }</optgroup>
          }
        </select>
      </div>
      <div><label class="form-label" for="nAmt">Amount (before GST)<span class="form-required">*</span></label><input id="nAmt" type="number" min="0" step="0.01" class="form-input" [ngModel]="noteTaxable()" (ngModelChange)="noteTaxable.set(+$event || 0)" /></div>
      <div>
        <label class="form-label" for="nGst">GST %</label>
        <select id="nGst" class="form-input" [ngModel]="noteGst()" (ngModelChange)="noteGst.set(+$event)">
          @for (r of gstRates; track r) { <option [ngValue]="r">{{ r === 0 ? 'No GST' : r + '%' }}</option> }
        </select>
      </div>
      <div class="flex items-end">
        @if (noteGst() > 0) { <label class="flex items-center gap-2 text-sm"><input type="checkbox" [ngModel]="noteInter()" (ngModelChange)="noteInter.set($event)" /> Inter-state (IGST)</label> }
      </div>
      <div class="flex flex-wrap items-center gap-6 rounded-lg bg-gray-50 p-3 text-sm md:col-span-3 dark:bg-gray-800">
        <span>Amount: <strong class="tabular-nums">{{ noteTaxable() | accAmount: false }}</strong></span>
        @if (noteGst() > 0) {
          @if (noteInter()) { <span>IGST: <strong class="tabular-nums">{{ noteTax() | accAmount: false }}</strong></span> }
          @else { <span>CGST: <strong class="tabular-nums">{{ noteCgst() | accAmount: false }}</strong></span><span>SGST: <strong class="tabular-nums">{{ noteTax() - noteCgst() | accAmount: false }}</strong></span> }
        }
        <span class="text-base">Total: <strong class="tabular-nums">₹{{ noteTotal() | accAmount: false }}</strong></span>
        @if (noteRow.ledgerId) {
          <button type="button" class="btn-secondary btn-sm ml-auto" (click)="toggleBills(noteRow)"><mat-icon>receipt</mat-icon> Adjust against bills</button>
        }
      </div>
      @if (noteRow.showBills) { <div class="md:col-span-3"><ng-container *ngTemplateOutlet="billsPanel; context: { $implicit: noteRow }" /></div> }
    </ng-template>

    <ng-template #billsPanel let-r>
      <div class="rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/50">
        @if (r.loadingBills) {
          <p class="text-sm text-gray-500">Loading bills...</p>
        } @else if (!r.bills?.length) {
          <p class="text-sm text-gray-500">No open bills for this party on {{ date | date: 'dd MMM yyyy' }}. The whole amount goes on account (advance).</p>
        } @else {
          <div class="mb-2 flex items-center justify-between text-xs text-gray-500">
            <span>Open bills, oldest first. Leave blank to keep an amount on account.</span>
            <button type="button" class="btn-secondary btn-sm" (click)="autoAllocate(r)">Fill oldest first</button>
          </div>
          <table class="w-full text-xs">
            <thead class="text-left text-gray-500"><tr><th class="py-1 font-medium">Bill</th><th class="py-1 font-medium">Date</th><th class="py-1 font-medium">Due</th><th class="py-1 text-right font-medium">Bill amount</th><th class="py-1 text-right font-medium">Pending</th><th class="w-32 py-1 text-right font-medium">Settle now</th></tr></thead>
            <tbody>
              @for (b of r.bills; track b.billVoucherId) {
                <tr class="border-t border-gray-200 dark:border-gray-700">
                  <td class="py-1">{{ b.billNumber }}@if (b.referenceNumber) { <span class="text-gray-500"> · {{ b.referenceNumber }}</span> }</td>
                  <td class="py-1">{{ b.billDate | date: 'dd MMM yy' }}</td>
                  <td class="py-1" [class.text-red-600]="b.overdueDays > 0">{{ b.dueDate | date: 'dd MMM yy' }}@if (b.overdueDays > 0) { ({{ b.overdueDays }}d late) }</td>
                  <td class="py-1 text-right tabular-nums">{{ b.amount | accAmount: false }}</td>
                  <td class="py-1 text-right tabular-nums">{{ b.pending | accAmount: false }}</td>
                  <td class="py-1 pl-2"><input type="number" min="0" step="0.01" class="form-input form-input-sm text-right" [(ngModel)]="r.alloc[b.billVoucherId]" [attr.aria-label]="'Settle ' + b.billNumber" /></td>
                </tr>
              }
            </tbody>
          </table>
          <p class="mt-2 text-right text-xs">
            Against bills: <strong class="tabular-nums">{{ allocated(r) | accAmount: false }}</strong>
            · On account: <strong class="tabular-nums" [class.text-red-600]="lineAmount(r) - allocated(r) < 0">{{ lineAmount(r) - allocated(r) | accAmount: false }}</strong>
          </p>
        }
      </div>
    </ng-template>
  `,
})
export class VoucherFormComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly types = TYPES;
  protected readonly gstRates = ACC_GST_RATES;
  protected readonly type = signal<AccManualVoucherType>('PAYMENT');
  protected readonly label = computed(() => ACC_VOUCHER_TYPE_LABELS[this.type()]);
  protected readonly hint = computed(() => TYPES.find((t) => t.type === this.type())?.hint ?? '');

  private readonly ledgers = signal<AccLedger[]>([]);
  protected readonly moneyLedgers = computed(() => this.ledgers().filter((l) => l.isActive && (l.kind === 'CASH' || l.kind === 'BANK')));
  /** Ledgers allowed on a line: everything except cash/bank (those have their own picker). */
  protected readonly rowLedgerGroups = computed(() => groupByName(this.ledgers().filter((l) => l.isActive && l.kind !== 'CASH' && l.kind !== 'BANK')));
  protected readonly noteParties = computed(() =>
    this.ledgers().filter((l) => l.isActive && (this.type() === 'DEBIT_NOTE' ? l.nature === 'LIABILITY' && l.groupCode !== 'DUTIES_TAXES' : l.nature === 'ASSET' && l.kind !== 'CASH' && l.kind !== 'BANK')),
  );
  protected readonly noteAgainstGroups = computed(() =>
    groupByName(this.ledgers().filter((l) => l.isActive && (l.nature === 'INCOME' || l.nature === 'EXPENSE') && !l.systemKey?.startsWith('INPUT_') && !l.systemKey?.startsWith('OUTPUT_'))),
  );

  protected date = todayIso();
  protected referenceNumber = '';
  protected narration = '';
  protected readonly rows = signal<Row[]>([newRow()]);
  protected moneyLedgerId = '';
  protected contraFrom = '';
  protected contraTo = '';
  protected contraAmount = 0;
  protected noteRow: Row = newRow();
  protected noteAgainstId = '';
  protected readonly noteTaxable = signal(0);
  protected readonly noteGst = signal(0);
  protected readonly noteInter = signal(false);
  protected readonly noteTax = computed(() => round2((this.noteTaxable() * this.noteGst()) / 100));
  protected readonly noteCgst = computed(() => (this.noteInter() ? 0 : round2(this.noteTax() / 2)));
  protected readonly noteTotal = computed(() => round2(this.noteTaxable() + this.noteTax()));
  protected readonly busy = signal(false);
  private prefillLedgerId = '';

  constructor() {
    this.route.paramMap.subscribe((p) => {
      const t = TYPES.find((x) => x.slug === p.get('type'))?.type ?? 'PAYMENT';
      this.type.set(t);
      this.reset(true);
    });
    this.prefillLedgerId = this.route.snapshot.queryParamMap.get('ledgerId') ?? '';
    this.accounts.ledgers().subscribe((res) => {
      if (!res.success) return;
      this.ledgers.set(res.data);
      this.applyDefaults();
    });
  }

  protected typeLabel(t: AccManualVoucherType): string {
    return ACC_VOUCHER_TYPE_LABELS[t];
  }

  private applyDefaults(): void {
    const money = this.moneyLedgers();
    if (!this.moneyLedgerId) this.moneyLedgerId = money.find((l) => l.kind === 'BANK')?.id ?? money[0]?.id ?? '';
    const key = this.type() === 'DEBIT_NOTE' ? 'PURCHASE_RETURN' : this.type() === 'CREDIT_NOTE' ? 'SALES_RETURN' : '';
    if (key) this.noteAgainstId = this.ledgers().find((l) => l.systemKey === key)?.id ?? '';
    if (this.prefillLedgerId && this.ledgers().some((l) => l.id === this.prefillLedgerId)) {
      const target = this.type() === 'DEBIT_NOTE' || this.type() === 'CREDIT_NOTE' ? this.noteRow : this.rows()[0];
      if (target && !target.ledgerId) {
        target.ledgerId = this.prefillLedgerId;
        this.ledgerChanged(target);
        target.showBills = true;
      }
    }
  }

  private reset(keepDate: boolean): void {
    if (!keepDate) this.date = todayIso();
    this.referenceNumber = '';
    this.narration = '';
    this.rows.set(this.type() === 'JOURNAL' ? [newRow(), newRow()] : [newRow()]);
    this.contraFrom = '';
    this.contraTo = '';
    this.contraAmount = 0;
    this.noteRow = newRow();
    this.noteTaxable.set(0);
    this.noteGst.set(0);
    this.noteInter.set(false);
    if (this.ledgers().length) this.applyDefaults();
  }

  // ------------------------------------------------------------- lines

  private ledger(id: string): AccLedger | undefined {
    return this.ledgers().find((l) => l.id === id);
  }

  /** Parties and other balance-sheet ledgers that can carry bills. */
  protected billWise(ledgerId: string): boolean {
    const l = this.ledger(ledgerId);
    return !!l && (l.kind === 'SUPPLIER' || l.kind === 'CUSTOMER' || l.groupCode === 'SUNDRY_CREDITORS' || l.groupCode === 'SUNDRY_DEBTORS' || (l.nature === 'LIABILITY' && l.groupCode !== 'DUTIES_TAXES'));
  }

  protected addRow(): void {
    this.rows.update((r) => [...r, newRow()]);
  }

  protected removeRow(i: number): void {
    this.rows.update((r) => r.filter((_, idx) => idx !== i));
  }

  /** Payment lines debit the party; receipt lines credit it. */
  protected rowAmount(r: Row): number {
    return this.type() === 'RECEIPT' ? r.credit : r.debit;
  }

  protected setRowAmount(r: Row, v: number): void {
    if (this.type() === 'RECEIPT') {
      r.credit = v;
      r.debit = 0;
    } else {
      r.debit = v;
      r.credit = 0;
    }
  }

  protected rowsTotal(): number {
    return round2(this.rows().reduce((s, r) => s + this.rowAmount(r), 0));
  }

  protected tdsTotal(): number {
    return round2(this.rows().reduce((s, r) => s + (this.billWise(r.ledgerId) ? +r.tds || 0 : 0), 0));
  }

  protected journalDr(): number {
    return round2(this.rows().reduce((s, r) => s + (+r.debit || 0), 0));
  }

  protected journalCr(): number {
    return round2(this.rows().reduce((s, r) => s + (+r.credit || 0), 0));
  }

  protected lineAmount(r: Row): number {
    if (r === this.noteRow) return this.noteTotal();
    return this.type() === 'JOURNAL' ? Math.max(+r.debit || 0, +r.credit || 0) : this.rowAmount(r);
  }

  protected allocated(r: Row): number {
    return round2(Object.values(r.alloc).reduce((s, v) => s + (+v || 0), 0));
  }

  protected ledgerChanged(r: Row): void {
    r.bills = null;
    r.alloc = {};
    r.showBills = false;
  }

  protected dateChanged(): void {
    // Open bills depend on the date: reload any panel that is showing.
    for (const r of [...this.rows(), this.noteRow]) {
      if (r.bills) {
        r.bills = null;
        r.alloc = {};
        if (r.showBills) this.loadBills(r);
      }
    }
  }

  protected toggleBills(r: Row): void {
    r.showBills = !r.showBills;
    if (r.showBills && !r.bills) this.loadBills(r);
  }

  private loadBills(r: Row): void {
    if (!r.ledgerId) return;
    r.loadingBills = true;
    this.accounts.bills({ ledgerId: r.ledgerId, asOf: this.date }).subscribe({
      next: (res) => {
        r.loadingBills = false;
        r.bills = res.success ? res.data : [];
        this.rows.update((x) => [...x]);
      },
      error: (err: unknown) => {
        r.loadingBills = false;
        r.bills = [];
        this.rows.update((x) => [...x]);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected autoAllocate(r: Row): void {
    let left = this.lineAmount(r);
    const alloc: Record<string, number> = {};
    for (const b of r.bills ?? []) {
      if (left <= 0) break;
      const take = round2(Math.min(left, Number(b.pending)));
      if (take > 0) alloc[b.billVoucherId] = take;
      left = round2(left - take);
    }
    r.alloc = alloc;
  }

  private allocationsOf(r: Row) {
    return Object.entries(r.alloc)
      .map(([billVoucherId, amount]) => ({ billVoucherId, amount: round2(+amount || 0) }))
      .filter((a) => a.amount > 0);
  }

  // -------------------------------------------------------------- save

  private buildLines(): CreateVoucherBody['lines'] | string {
    const t = this.type();
    if (t === 'CONTRA') {
      if (!this.contraFrom || !this.contraTo) return 'Choose both accounts.';
      if (this.contraFrom === this.contraTo) return 'From and To must be different accounts.';
      if (!(this.contraAmount > 0)) return 'Enter the amount.';
      return [
        { ledgerId: this.contraTo, debit: this.contraAmount, credit: 0 },
        { ledgerId: this.contraFrom, debit: 0, credit: this.contraAmount },
      ];
    }

    if (t === 'DEBIT_NOTE' || t === 'CREDIT_NOTE') {
      if (!this.noteRow.ledgerId) return t === 'DEBIT_NOTE' ? 'Choose the supplier.' : 'Choose the customer.';
      if (!this.noteAgainstId) return 'Choose the against ledger.';
      if (this.noteTaxable() <= 0) return 'Enter the amount.';
      const inter = this.noteGst() > 0 && this.noteInter();
      const prefix = t === 'DEBIT_NOTE' ? 'INPUT_' : 'OUTPUT_';
      const sys = (k: string) => this.ledgers().find((l) => l.systemKey === prefix + k)?.id ?? '';
      const tax = this.noteTax();
      const cgst = inter ? 0 : this.noteCgst();
      const taxLines = [
        { ledgerId: sys('IGST'), amount: inter ? tax : 0 },
        { ledgerId: sys('CGST'), amount: cgst },
        { ledgerId: sys('SGST'), amount: inter ? 0 : round2(tax - cgst) },
      ].filter((x) => x.amount > 0);
      if (taxLines.some((x) => !x.ledgerId)) return 'GST ledgers are missing in Accounts.';
      // Debit note: Dr supplier, Cr returns + input GST. Credit note: the mirror image.
      const partySide = t === 'DEBIT_NOTE' ? 'debit' : 'credit';
      const otherSide = t === 'DEBIT_NOTE' ? 'credit' : 'debit';
      const line = (ledgerId: string, side: string, amount: number) => ({ ledgerId, debit: side === 'debit' ? amount : 0, credit: side === 'credit' ? amount : 0 });
      return [
        { ...line(this.noteRow.ledgerId, partySide, this.noteTotal()), allocations: this.allocationsOf(this.noteRow) },
        line(this.noteAgainstId, otherSide, this.noteTaxable()),
        ...taxLines.map((x) => line(x.ledgerId, otherSide, x.amount)),
      ];
    }

    const rows = this.rows().filter((r) => r.ledgerId || r.debit || r.credit);
    if (rows.some((r) => !r.ledgerId)) return 'Choose a ledger on every line.';
    if (t === 'JOURNAL') {
      if (rows.length < 2) return 'A journal needs at least two lines.';
      if (rows.some((r) => !(+r.debit > 0) && !(+r.credit > 0))) return 'Enter a debit or credit on every line.';
      if (this.journalDr() !== this.journalCr()) return 'Total debit and credit must be equal.';
      return rows.map((r) => ({ ledgerId: r.ledgerId, debit: +r.debit || 0, credit: +r.credit || 0, allocations: this.allocationsOf(r) }));
    }

    if (!this.moneyLedgerId) return t === 'PAYMENT' ? 'Choose where it was paid from.' : 'Choose where it was received.';
    if (rows.length === 0 || rows.some((r) => !(this.rowAmount(r) > 0))) return 'Enter an amount on every line.';
    if (rows.some((r) => this.billWise(r.ledgerId) && (+r.tds || 0) >= this.rowAmount(r))) return 'TDS must be less than the line amount.';
    const total = round2(rows.reduce((s, r) => s + this.rowAmount(r), 0));
    const tds = this.tdsTotal();
    const lines: CreateVoucherBody['lines'] = rows.map((r) => ({ ledgerId: r.ledgerId, debit: r.debit, credit: r.credit, allocations: this.allocationsOf(r) }));
    if (tds > 0) {
      // Payment: we keep the TDS and owe it to the government. Receipt: the customer kept it; we claim it.
      const key = t === 'PAYMENT' ? 'TDS_PAYABLE' : 'TDS_RECEIVABLE';
      const tdsLedger = this.ledgers().find((l) => l.systemKey === key)?.id;
      if (!tdsLedger) return 'The TDS ledger is missing in Accounts.';
      lines.push(t === 'PAYMENT' ? { ledgerId: tdsLedger, debit: 0, credit: tds } : { ledgerId: tdsLedger, debit: tds, credit: 0 });
    }
    const net = round2(total - tds);
    lines.push(t === 'PAYMENT' ? { ledgerId: this.moneyLedgerId, debit: 0, credit: net } : { ledgerId: this.moneyLedgerId, debit: net, credit: 0 });
    return lines;
  }

  protected save(another: boolean): void {
    const lines = this.buildLines();
    if (typeof lines === 'string') return this.toast.error(lines);
    for (const r of [...this.rows(), this.noteRow]) {
      if (this.allocated(r) - this.lineAmount(r) > 0.005) return this.toast.error('Bills settled are more than the amount on that line.');
    }
    this.busy.set(true);
    this.accounts
      .createVoucher({ type: this.type(), date: this.date, referenceNumber: this.referenceNumber || undefined, narration: this.narration || undefined, lines })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) return this.toast.error(res.error.message);
          this.toast.success(`${this.label()} ${res.data.voucherNumber} saved.`);
          if (another) this.reset(true);
          else void this.router.navigate(['/accounts/day-book']);
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }
}

function groupByName(ledgers: AccLedger[]): Array<{ name: string; ledgers: AccLedger[] }> {
  const map = new Map<string, AccLedger[]>();
  for (const l of ledgers) map.set(l.groupName, [...(map.get(l.groupName) ?? []), l]);
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, list]) => ({ name, ledgers: list }));
}
