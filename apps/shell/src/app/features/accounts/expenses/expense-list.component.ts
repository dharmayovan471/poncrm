import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { HasPermissionDirective } from '../../../core/auth/has-permission.directive';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { AccAmountPipe } from '../accounts.pipes';
import type { AccExpense, AccLedger, ExpenseList } from '../models/accounts.models';
import { AccountsService, monthStartIso, todayIso } from '../services/accounts.service';

const STATUS_CLASS: Record<string, string> = {
  PAID: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  UNPAID: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  CANCELLED: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
};

@Component({
  selector: 'app-expense-list',
  imports: [DatePipe, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe, HasPermissionDirective],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Expenses' }]" />
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-page-title">Expenses</h1>
          <p class="text-sm text-gray-500 dark:text-gray-400">Daily expenses: EB, rent, salary, tea, diesel and the rest.</p>
        </div>
        <a *appHasPermission="perms.EXPENSE_CREATE" routerLink="/accounts/expenses/new" class="btn-primary"><mat-icon>add</mat-icon> New Expense</a>
      </div>

      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-4 dark:bg-gray-900">
        <div><label class="form-label" for="exFrom">From</label><input id="exFrom" type="date" class="form-input form-input-sm" [(ngModel)]="from" /></div>
        <div><label class="form-label" for="exTo">To</label><input id="exTo" type="date" class="form-input form-input-sm" [(ngModel)]="to" /></div>
        <div>
          <label class="form-label" for="exStatus">Status</label>
          <select id="exStatus" class="form-input form-input-sm" [(ngModel)]="status">
            <option value="">All</option><option value="PAID">Paid</option><option value="UNPAID">Unpaid</option><option value="CANCELLED">Cancelled</option>
          </select>
        </div>
        <div class="min-w-48 flex-1"><label class="form-label" for="exSearch">Search</label><input id="exSearch" class="form-input form-input-sm" placeholder="Number, payee, bill no..." [(ngModel)]="search" (keyup.enter)="load(1)" /></div>
        <button type="button" class="btn-secondary btn-sm" (click)="load(1)">Apply</button>
      </div>

      @if (payingId()) {
        <div class="theme-card flex flex-wrap items-end gap-3 border-l-4 border-[var(--app-accent)] bg-white p-4 dark:bg-gray-900">
          <span class="text-sm font-medium">Pay {{ payingNumber() }}</span>
          <div><label class="form-label" for="payDate">Date</label><input id="payDate" type="date" class="form-input form-input-sm" [(ngModel)]="payDate" /></div>
          <div class="min-w-48">
            <label class="form-label" for="payFrom">Paid from</label>
            <select id="payFrom" class="form-input form-input-sm" [(ngModel)]="payFrom">
              @for (l of moneyLedgers(); track l.id) { <option [value]="l.id">{{ l.name }}</option> }
            </select>
          </div>
          <div><label class="form-label" for="payRef">Reference</label><input id="payRef" class="form-input form-input-sm" placeholder="Cheque / UTR" [(ngModel)]="payRef" /></div>
          <button type="button" class="btn-primary btn-sm" [disabled]="busy()" (click)="confirmPay()">Record payment</button>
          <button type="button" class="btn-secondary btn-sm" (click)="payingId.set(null)">Cancel</button>
        </div>
      }

      @if (state() === 'loading') {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (state() === 'error') {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ errorMessage() }}</div>
      } @else if (data(); as d) {
        <div class="flex flex-wrap gap-6 text-sm">
          <span>Total: <strong class="tabular-nums">₹{{ d.summary.amount | accAmount: false }}</strong></span>
          <span>Unpaid: <strong class="tabular-nums text-amber-700">₹{{ d.summary.unpaid | accAmount: false }}</strong></span>
        </div>
        @if (d.items.length === 0) {
          <div class="theme-card flex flex-col items-center gap-2 bg-white p-12 text-center dark:bg-gray-900">
            <mat-icon class="text-[40px] text-gray-300">receipt_long</mat-icon>
            <p class="text-gray-500 dark:text-gray-400">No expenses in this period.</p>
          </div>
        } @else {
          <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
            <div class="overflow-x-auto">
              <table class="w-full text-sm">
                <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                  <tr>
                    <th class="px-4 py-2 font-medium">Number</th><th class="px-4 py-2 font-medium">Date</th><th class="px-4 py-2 font-medium">Expense head</th>
                    <th class="px-4 py-2 font-medium">Payee / Bill</th><th class="px-4 py-2 font-medium">Paid from / Owed to</th>
                    <th class="px-4 py-2 text-right font-medium">GST</th><th class="px-4 py-2 text-right font-medium">Total (₹)</th>
                    <th class="px-4 py-2 font-medium">Status</th><th class="px-4 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of d.items; track e.id) {
                    <tr class="border-t border-gray-100 dark:border-gray-800" [class.opacity-60]="e.status === 'CANCELLED'">
                      <td class="px-4 py-2 font-mono text-xs">{{ e.expenseNumber }}</td>
                      <td class="px-4 py-2 whitespace-nowrap">{{ e.expenseDate | date: 'dd MMM yyyy' }}</td>
                      <td class="px-4 py-2">{{ e.expenseLedgerName }}</td>
                      <td class="px-4 py-2 text-xs">{{ e.payeeName || '—' }}@if (e.billNumber) {<span class="block text-gray-500">Bill {{ e.billNumber }}</span>}</td>
                      <td class="px-4 py-2 text-xs">{{ e.paidFromLedgerName || e.creditorLedgerName || '—' }}</td>
                      <td class="px-4 py-2 text-right tabular-nums">{{ +e.cgstAmount + +e.sgstAmount + +e.igstAmount | accAmount }}</td>
                      <td class="px-4 py-2 text-right font-medium tabular-nums">{{ e.totalAmount | accAmount: false }}</td>
                      <td class="px-4 py-2">
                        <span class="rounded-full px-2 py-0.5 text-[11px] font-semibold" [class]="statusClass(e.status)" [title]="e.cancelReason || ''">{{ e.status }}</span>
                      </td>
                      <td class="px-4 py-2 text-right whitespace-nowrap">
                        @if (e.status === 'UNPAID') {
                          <button *appHasPermission="perms.EXPENSE_CREATE" type="button" class="mr-2 text-xs font-medium text-accent hover:underline" (click)="startPay(e)">Pay</button>
                        }
                        @if (e.status !== 'CANCELLED') {
                          <button *appHasPermission="perms.VOUCHER_CANCEL" type="button" class="text-gray-400 hover:text-red-600" [attr.aria-label]="'Cancel ' + e.expenseNumber" (click)="cancel(e)">
                            <mat-icon class="text-[16px]">block</mat-icon>
                          </button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
          @if (d.totalPages > 1) {
            <div class="flex items-center justify-end gap-2 text-sm">
              <button type="button" class="btn-secondary btn-sm" [disabled]="d.page <= 1" (click)="load(d.page - 1)">Previous</button>
              <span>Page {{ d.page }} of {{ d.totalPages }}</span>
              <button type="button" class="btn-secondary btn-sm" [disabled]="d.page >= d.totalPages" (click)="load(d.page + 1)">Next</button>
            </div>
          }
        }
      }
    </div>
  `,
})
export class ExpenseListComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  protected readonly perms = PERMISSIONS;

  protected from = monthStartIso();
  protected to = todayIso();
  protected status = '';
  protected search = '';

  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<ExpenseList | null>(null);
  protected readonly busy = signal(false);

  protected readonly moneyLedgers = signal<AccLedger[]>([]);
  protected readonly payingId = signal<string | null>(null);
  protected readonly payingNumber = signal('');
  protected payDate = todayIso();
  protected payFrom = '';
  protected payRef = '';

  constructor() {
    this.load(1);
  }

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? '';
  }

  protected load(page: number): void {
    this.state.set('loading');
    this.accounts
      .expenses({ from: this.from || undefined, to: this.to || undefined, status: (this.status || undefined) as 'PAID' | undefined, search: this.search || undefined, page, pageSize: 25 })
      .subscribe({
        next: (res) => {
          if (res.success) {
            this.data.set(res.data);
            this.state.set('ready');
          } else {
            this.errorMessage.set(res.error.message);
            this.state.set('error');
          }
        },
        error: (err: unknown) => {
          this.errorMessage.set(extractApiError(err).message);
          this.state.set('error');
        },
      });
  }

  protected startPay(e: AccExpense): void {
    this.payingId.set(e.id);
    this.payingNumber.set(`${e.expenseNumber} (₹${e.totalAmount})`);
    this.payDate = todayIso();
    this.payRef = '';
    if (this.moneyLedgers().length === 0) {
      this.accounts.ledgers({ kinds: 'CASH,BANK' }).subscribe((res) => {
        if (res.success) {
          this.moneyLedgers.set(res.data);
          this.payFrom = res.data[0]?.id ?? '';
        }
      });
    }
  }

  protected confirmPay(): void {
    const id = this.payingId();
    if (!id || !this.payFrom) return;
    this.busy.set(true);
    this.accounts.payExpense(id, { paymentDate: this.payDate, paidFromLedgerId: this.payFrom, referenceNumber: this.payRef || undefined }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.toast.success('Payment recorded.');
        this.payingId.set(null);
        this.load(this.data()?.page ?? 1);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected cancel(e: AccExpense): void {
    promptDialog(this.dialog, { title: `Cancel ${e.expenseNumber}`, label: 'Reason', confirmLabel: 'Cancel expense', required: true }).subscribe((reason) => {
      if (!reason) return;
      this.accounts.cancelExpense(e.id, reason).subscribe({
        next: (res) => {
          if (!res.success) return this.toast.error(res.error.message);
          this.toast.success('Expense cancelled.');
          this.load(this.data()?.page ?? 1);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
