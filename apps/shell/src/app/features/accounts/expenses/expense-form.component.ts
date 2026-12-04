import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterLink } from '@angular/router';
import { ACC_GST_RATES, PERMISSIONS, type CreateExpenseBody } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { AccAmountPipe } from '../accounts.pipes';
import type { AccGroup, AccLedger } from '../models/accounts.models';
import { AccountsService, todayIso } from '../services/accounts.service';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** One expense: what it was for, how much (GST optional), and whether it is paid now or owed. */
@Component({
  selector: 'app-expense-form',
  imports: [FormsModule, MatIconModule, RouterLink, BreadcrumbComponent, AccAmountPipe],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Expenses', route: '/accounts/expenses' }, { label: 'New' }]" />
      <h1 class="text-page-title">New Expense</h1>

      <div class="theme-card grid grid-cols-1 gap-4 bg-white p-5 md:grid-cols-3 dark:bg-gray-900">
        <div><label class="form-label" for="eDate">Date<span class="form-required">*</span></label><input id="eDate" type="date" class="form-input" [(ngModel)]="expenseDate" /></div>
        <div class="md:col-span-2">
          <label class="form-label" for="eHead">Expense head<span class="form-required">*</span></label>
          <div class="flex gap-2">
            <select id="eHead" class="form-input flex-1" [(ngModel)]="expenseLedgerId">
              <option value="">Choose...</option>
              @for (l of heads(); track l.id) { <option [value]="l.id">{{ l.name }}</option> }
            </select>
            @if (canManage) {
              <button type="button" class="btn-secondary" title="Add a new expense head" (click)="addHead()"><mat-icon>add</mat-icon></button>
            }
          </div>
        </div>
        <div><label class="form-label" for="ePayee">Paid to / Vendor</label><input id="ePayee" class="form-input" placeholder="e.g. TNEB, landlord" [(ngModel)]="payeeName" /></div>
        <div><label class="form-label" for="eBill">Bill number</label><input id="eBill" class="form-input" [(ngModel)]="billNumber" /></div>
        <div><label class="form-label" for="eBillDate">Bill date</label><input id="eBillDate" type="date" class="form-input" [(ngModel)]="billDate" /></div>

        <div><label class="form-label" for="eAmt">Amount (before GST)<span class="form-required">*</span></label><input id="eAmt" type="number" min="0" step="0.01" class="form-input" [ngModel]="amount()" (ngModelChange)="amount.set(+$event || 0)" /></div>
        <div>
          <label class="form-label" for="eGst">GST %</label>
          <select id="eGst" class="form-input" [ngModel]="gst()" (ngModelChange)="gst.set(+$event)">
            @for (r of gstRates; track r) { <option [ngValue]="r">{{ r === 0 ? 'No GST' : r + '%' }}</option> }
          </select>
        </div>
        <div class="flex items-end">
          @if (gst() > 0) {
            <label class="flex items-center gap-2 text-sm"><input type="checkbox" [ngModel]="inter()" (ngModelChange)="inter.set($event)" /> Inter-state (IGST)</label>
          }
        </div>

        <div class="rounded-lg bg-gray-50 p-3 text-sm md:col-span-3 dark:bg-gray-800">
          <div class="flex flex-wrap gap-6">
            <span>Amount: <strong class="tabular-nums">{{ amount() | accAmount: false }}</strong></span>
            @if (gst() > 0) {
              @if (inter()) { <span>IGST: <strong class="tabular-nums">{{ tax() | accAmount: false }}</strong></span> }
              @else {
                <span>CGST: <strong class="tabular-nums">{{ cgst() | accAmount: false }}</strong></span>
                <span>SGST: <strong class="tabular-nums">{{ tax() - cgst() | accAmount: false }}</strong></span>
              }
            }
            <span class="text-base">Total: <strong class="tabular-nums">₹{{ total() | accAmount: false }}</strong></span>
          </div>
        </div>

        <div class="md:col-span-3">
          <span class="form-label">Payment</span>
          <div class="flex gap-4 text-sm">
            <label class="flex items-center gap-2"><input type="radio" name="pay" value="PAID" [(ngModel)]="paymentStatus" /> Paid now</label>
            <label class="flex items-center gap-2"><input type="radio" name="pay" value="UNPAID" [(ngModel)]="paymentStatus" /> Not paid yet (owed)</label>
          </div>
        </div>
        @if (paymentStatus === 'PAID') {
          <div>
            <label class="form-label" for="eFrom">Paid from<span class="form-required">*</span></label>
            <select id="eFrom" class="form-input" [(ngModel)]="paidFromLedgerId">
              @for (l of moneyLedgers(); track l.id) { <option [value]="l.id">{{ l.name }}</option> }
            </select>
          </div>
          <div><label class="form-label" for="eBy">Paid by (person)</label><input id="eBy" class="form-input" placeholder="Optional" [(ngModel)]="paidBy" /></div>
        } @else {
          <div class="md:col-span-2">
            <label class="form-label" for="eTo">Owed to<span class="form-required">*</span></label>
            <select id="eTo" class="form-input" [(ngModel)]="creditorLedgerId">
              <option value="">Choose...</option>
              @for (l of creditors(); track l.id) { <option [value]="l.id">{{ l.name }} ({{ l.groupName }})</option> }
            </select>
            <p class="mt-1 text-xs text-gray-500">A supplier, or a creditor ledger such as "TNEB" under Sundry Creditors.</p>
          </div>
        }
        <div class="md:col-span-3"><label class="form-label" for="eRemarks">Remarks</label><textarea id="eRemarks" rows="2" class="form-input" [(ngModel)]="remarks"></textarea></div>
      </div>

      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn-primary" [disabled]="busy()" (click)="save(false)">Save</button>
        <button type="button" class="btn-secondary" [disabled]="busy()" (click)="save(true)">Save &amp; New</button>
        <a routerLink="/accounts/expenses" class="btn-secondary">Cancel</a>
      </div>
    </div>
  `,
})
export class ExpenseFormComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  protected readonly canManage = inject(PermissionService).has(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  protected readonly gstRates = ACC_GST_RATES;

  private readonly ledgers = signal<AccLedger[]>([]);
  private readonly groups = signal<AccGroup[]>([]);
  protected readonly heads = computed(() => this.ledgers().filter((l) => l.nature === 'EXPENSE' && l.groupCode !== 'PURCHASE_ACCOUNTS' && !l.systemKey));
  protected readonly moneyLedgers = computed(() => this.ledgers().filter((l) => l.kind === 'CASH' || l.kind === 'BANK'));
  protected readonly creditors = computed(() => this.ledgers().filter((l) => l.nature === 'LIABILITY' && l.groupCode !== 'DUTIES_TAXES'));

  protected expenseDate = todayIso();
  protected expenseLedgerId = '';
  protected payeeName = '';
  protected billNumber = '';
  protected billDate = '';
  protected paymentStatus: 'PAID' | 'UNPAID' = 'PAID';
  protected paidFromLedgerId = '';
  protected creditorLedgerId = '';
  protected paidBy = '';
  protected remarks = '';
  protected readonly amount = signal(0);
  protected readonly gst = signal(0);
  protected readonly inter = signal(false);
  protected readonly busy = signal(false);

  protected readonly tax = computed(() => round2((this.amount() * this.gst()) / 100));
  protected readonly cgst = computed(() => (this.inter() ? 0 : round2(this.tax() / 2)));
  protected readonly total = computed(() => round2(this.amount() + this.tax()));

  constructor() {
    this.loadLedgers();
    this.accounts.groups().subscribe((res) => res.success && this.groups.set(res.data));
  }

  private loadLedgers(selectId?: string): void {
    this.accounts.ledgers().subscribe((res) => {
      if (!res.success) return;
      this.ledgers.set(res.data);
      if (!this.paidFromLedgerId) this.paidFromLedgerId = this.moneyLedgers().find((l) => l.systemKey === 'CASH')?.id ?? this.moneyLedgers()[0]?.id ?? '';
      if (selectId) this.expenseLedgerId = selectId;
    });
  }

  protected addHead(): void {
    const group = this.groups().find((g) => g.code === 'INDIRECT_EXPENSES');
    if (!group) return;
    promptDialog(this.dialog, { title: 'New expense head', label: 'Name (e.g. Generator Diesel)', confirmLabel: 'Add', required: true, maxLength: 200 }).subscribe((name) => {
      if (!name) return;
      this.accounts.createLedger({ name, groupId: group.id, kind: 'GENERAL', openingBalance: 0, openingType: 'DR' }).subscribe({
        next: (res) => {
          if (!res.success) return this.toast.error(res.error.message);
          this.toast.success(`"${res.data.name}" added.`);
          this.loadLedgers(res.data.id);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  protected save(another: boolean): void {
    if (!this.expenseLedgerId) return this.toast.error('Choose the expense head.');
    if (this.amount() <= 0) return this.toast.error('Enter the amount.');
    const body: CreateExpenseBody = {
      expenseDate: this.expenseDate,
      expenseLedgerId: this.expenseLedgerId,
      taxableAmount: this.amount(),
      gstPercent: this.gst(),
      isInterState: this.gst() > 0 && this.inter(),
      paymentStatus: this.paymentStatus,
      paidFromLedgerId: this.paymentStatus === 'PAID' ? this.paidFromLedgerId : undefined,
      creditorLedgerId: this.paymentStatus === 'UNPAID' ? this.creditorLedgerId || undefined : undefined,
      payeeName: this.payeeName || undefined,
      billNumber: this.billNumber || undefined,
      billDate: this.billDate || undefined,
      paidBy: this.paidBy || undefined,
      remarks: this.remarks || undefined,
    };
    this.busy.set(true);
    this.accounts.createExpense(body).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.toast.success(`Expense ${res.data.expenseNumber} saved.`);
        if (another) {
          this.amount.set(0);
          this.payeeName = '';
          this.billNumber = '';
          this.billDate = '';
          this.remarks = '';
        } else {
          void this.router.navigate(['/accounts/expenses']);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
