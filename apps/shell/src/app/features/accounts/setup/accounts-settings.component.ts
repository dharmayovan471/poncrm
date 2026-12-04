import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { AccLedger } from '../models/accounts.models';
import { AccountsService } from '../services/accounts.service';

@Component({
  selector: 'app-accounts-settings',
  imports: [FormsModule, MatIconModule, RouterLink, BreadcrumbComponent],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Settings' }]" />
      <h1 class="text-page-title">Accounts Settings</h1>
      <div class="theme-card flex max-w-2xl flex-col gap-4 bg-white p-5 dark:bg-gray-900">
        <div>
          <label class="form-label" for="sStart">Books start date</label>
          <input id="sStart" type="date" class="form-input w-56" [disabled]="!canEdit" [(ngModel)]="booksStartDate" />
          <p class="mt-1 text-xs text-gray-500">Purchase and Sales documents dated from this day post to the books automatically. Anything earlier belongs in Opening Balances.</p>
        </div>
        <div>
          <label class="form-label" for="sBank">Default bank account</label>
          <select id="sBank" class="form-input w-80" [disabled]="!canEdit" [(ngModel)]="defaultBankLedgerId">
            <option value="">First bank account</option>
            @for (b of banks(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
          </select>
          <p class="mt-1 text-xs text-gray-500">Used for supplier payments and customer receipts made by bank transfer, cheque, UPI or card. Cash goes to the Cash ledger.</p>
          @if (banks().length === 0) {
            <a routerLink="/accounts/ledgers" [queryParams]="{ new: 'BANK' }" class="mt-1 inline-block text-sm font-medium text-accent hover:underline">Add your bank account first</a>
          }
        </div>
        @if (canEdit) {
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn-primary" [disabled]="busy()" (click)="save()">Save</button>
            <button type="button" class="btn-secondary" [disabled]="busy()" (click)="postPending()" title="Posts Purchase/Sales documents from the start date that are not in the books yet">
              <mat-icon>sync</mat-icon> Post pending documents
            </button>
          </div>
        }
      </div>
    </div>
  `,
})
export class AccountsSettingsComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  protected readonly canEdit = inject(PermissionService).has(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  protected readonly banks = signal<AccLedger[]>([]);
  protected readonly busy = signal(false);
  protected booksStartDate = '';
  protected defaultBankLedgerId = '';

  constructor() {
    this.accounts.settings().subscribe((res) => {
      if (!res.success) return this.toast.error(res.error.message);
      this.booksStartDate = res.data.booksStartDate;
      this.defaultBankLedgerId = res.data.defaultBankLedgerId ?? '';
    });
    this.accounts.ledgers({ kind: 'BANK' }).subscribe((res) => res.success && this.banks.set(res.data));
  }

  protected save(): void {
    this.busy.set(true);
    this.accounts.updateSettings({ booksStartDate: this.booksStartDate, defaultBankLedgerId: this.defaultBankLedgerId || null }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.toast.success('Settings saved.');
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected postPending(): void {
    this.busy.set(true);
    this.accounts.postPending().subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.toast.success(`Checked ${res.data.checked} document(s). See Unposted Documents for any that failed.`);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
