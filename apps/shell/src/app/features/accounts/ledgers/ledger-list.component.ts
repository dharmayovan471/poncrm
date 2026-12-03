import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PERMISSIONS, type CreateAccLedgerBody } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { HasPermissionDirective } from '../../../core/auth/has-permission.directive';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { AccAmountPipe, DrCrPipe } from '../accounts.pipes';
import type { AccGroup, AccLedger } from '../models/accounts.models';
import { AccountsService } from '../services/accounts.service';

type Tab = 'ALL' | 'MONEY' | 'SUPPLIER' | 'CUSTOMER' | 'EXPENSE' | 'OTHER';
const KIND_LABEL: Record<string, string> = { GENERAL: 'General', CASH: 'Cash', BANK: 'Bank', SUPPLIER: 'Supplier', CUSTOMER: 'Customer' };

@Component({
  selector: 'app-ledger-list',
  imports: [FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent, AccAmountPipe, DrCrPipe, HasPermissionDirective],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Ledgers' }]" />
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-page-title">Ledgers</h1>
          <p class="text-sm text-gray-500 dark:text-gray-400">Suppliers and customers get a ledger automatically. Add banks, expense heads, loans and capital here.</p>
        </div>
        <div class="flex gap-2">
          <a routerLink="/accounts/groups" class="btn-secondary"><mat-icon>account_tree</mat-icon> Groups</a>
          <button *appHasPermission="perms.ACCOUNTS_MASTER_MANAGE" type="button" class="btn-primary" (click)="startNew('GENERAL')"><mat-icon>add</mat-icon> New Ledger</button>
        </div>
      </div>

      @if (editing()) {
        <div class="theme-card bg-white p-5 dark:bg-gray-900">
          <h2 class="text-section-heading mb-3">{{ editId() ? 'Edit ledger' : 'New ledger' }}</h2>
          <div class="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div class="md:col-span-2">
              <label class="form-label" for="lName">Name<span class="form-required">*</span></label>
              <input id="lName" class="form-input form-input-sm" [disabled]="isParty()" [(ngModel)]="form.name" />
            </div>
            <div>
              <label class="form-label" for="lKind">Type</label>
              <select id="lKind" class="form-input form-input-sm" [disabled]="locked()" [ngModel]="form.kind" (ngModelChange)="onKind($event)">
                <option value="GENERAL">General</option><option value="BANK">Bank account</option><option value="CASH">Cash</option>
                @if (isParty()) { <option [value]="form.kind">{{ kindLabel(form.kind) }}</option> }
              </select>
            </div>
            <div>
              <label class="form-label" for="lGroup">Group<span class="form-required">*</span></label>
              <select id="lGroup" class="form-input form-input-sm" [disabled]="locked()" [(ngModel)]="form.groupId">
                @for (g of groups(); track g.id) { <option [value]="g.id">{{ g.name }}</option> }
              </select>
            </div>
            @if (form.kind === 'BANK') {
              <div><label class="form-label" for="lBank">Bank name</label><input id="lBank" class="form-input form-input-sm" [(ngModel)]="form.bankName" /></div>
              <div><label class="form-label" for="lAcc">Account number</label><input id="lAcc" class="form-input form-input-sm" [(ngModel)]="form.accountNumber" /></div>
              <div><label class="form-label" for="lIfsc">IFSC</label><input id="lIfsc" class="form-input form-input-sm" [(ngModel)]="form.ifsc" /></div>
              <div><label class="form-label" for="lBranch">Branch</label><input id="lBranch" class="form-input form-input-sm" [(ngModel)]="form.branch" /></div>
            }
            <div><label class="form-label" for="lGstin">GSTIN</label><input id="lGstin" class="form-input form-input-sm" [(ngModel)]="form.gstin" /></div>
            <div><label class="form-label" for="lOpen">Opening balance</label><input id="lOpen" type="number" min="0" step="0.01" class="form-input form-input-sm" [(ngModel)]="form.openingBalance" /></div>
            <div>
              <label class="form-label" for="lOpenType">Dr / Cr</label>
              <select id="lOpenType" class="form-input form-input-sm" [(ngModel)]="form.openingType"><option value="DR">Dr</option><option value="CR">Cr</option></select>
            </div>
            <div class="md:col-span-4"><label class="form-label" for="lNotes">Notes</label><input id="lNotes" class="form-input form-input-sm" [(ngModel)]="form.notes" /></div>
          </div>
          <div class="mt-3 flex gap-2">
            <button type="button" class="btn-primary btn-sm" [disabled]="busy()" (click)="save()">Save</button>
            <button type="button" class="btn-secondary btn-sm" (click)="editing.set(false)">Cancel</button>
          </div>
        </div>
      }

      <div class="flex flex-wrap items-center gap-2">
        @for (t of tabs; track t.key) {
          <button type="button" class="rounded-full px-3 py-1 text-sm" [class]="tab() === t.key ? 'bg-[var(--app-accent)] text-white' : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'" (click)="tab.set(t.key)">{{ t.label }}</button>
        }
        <input class="form-input form-input-sm ml-auto w-56" placeholder="Search ledgers" [ngModel]="search()" (ngModelChange)="search.set($event)" />
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else {
        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                <tr>
                  <th class="px-4 py-2 font-medium">Code</th><th class="px-4 py-2 font-medium">Ledger</th><th class="px-4 py-2 font-medium">Group</th>
                  <th class="px-4 py-2 font-medium">Type</th><th class="px-4 py-2 text-right font-medium">Opening (₹)</th><th class="px-4 py-2 text-right font-medium">Balance (₹)</th><th class="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody>
                @for (l of visible(); track l.id) {
                  <tr class="group border-t border-gray-100 dark:border-gray-800" [class.opacity-60]="!l.isActive">
                    <td class="px-4 py-2 font-mono text-xs">{{ l.code }}</td>
                    <td class="px-4 py-2">
                      <a [routerLink]="['/accounts/reports/ledger']" [queryParams]="{ ledgerId: l.id }" class="font-medium hover:underline">{{ l.name }}</a>
                      @if (l.accountNumber) { <span class="block text-xs text-gray-500">{{ l.bankName }} · {{ l.accountNumber }}</span> }
                    </td>
                    <td class="px-4 py-2 text-xs text-gray-600 dark:text-gray-300">{{ l.groupName }}</td>
                    <td class="px-4 py-2 text-xs">{{ kindLabel(l.kind) }}@if (l.isSystem) { <span class="ml-1 rounded bg-gray-100 px-1 text-[10px] text-gray-500 dark:bg-gray-800">system</span> }</td>
                    <td class="px-4 py-2 text-right tabular-nums">{{ l.openingBalance | accAmount }}@if (+l.openingBalance) { {{ l.openingType === 'DR' ? 'Dr' : 'Cr' }} }</td>
                    <td class="px-4 py-2 text-right font-medium tabular-nums">{{ l.balance | drCr }}</td>
                    <td class="px-4 py-2 text-right">
                      <span *appHasPermission="perms.ACCOUNTS_MASTER_MANAGE" class="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button type="button" class="text-gray-400 hover:text-[var(--app-accent)]" [attr.aria-label]="'Edit ' + l.name" (click)="startEdit(l)"><mat-icon class="text-[16px]">edit</mat-icon></button>
                        @if (!l.isSystem && l.kind !== 'SUPPLIER' && l.kind !== 'CUSTOMER') {
                          <button type="button" class="text-gray-400 hover:text-red-600" [attr.aria-label]="'Delete ' + l.name" (click)="remove(l)"><mat-icon class="text-[16px]">delete_outline</mat-icon></button>
                        }
                      </span>
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="px-4 py-10 text-center text-gray-500">No ledgers here.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }
    </div>
  `,
})
export class LedgerListComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  protected readonly perms = PERMISSIONS;

  protected readonly tabs: Array<{ key: Tab; label: string }> = [
    { key: 'ALL', label: 'All' },
    { key: 'MONEY', label: 'Cash & Bank' },
    { key: 'SUPPLIER', label: 'Suppliers' },
    { key: 'CUSTOMER', label: 'Customers' },
    { key: 'EXPENSE', label: 'Expenses' },
    { key: 'OTHER', label: 'Others' },
  ];
  protected readonly tab = signal<Tab>('ALL');
  protected readonly search = signal('');
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly ledgers = signal<AccLedger[]>([]);
  protected readonly groups = signal<AccGroup[]>([]);

  protected readonly visible = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.ledgers().filter((l) => {
      const t = this.tab();
      const inTab =
        t === 'ALL' ||
        (t === 'MONEY' && (l.kind === 'CASH' || l.kind === 'BANK')) ||
        (t === 'SUPPLIER' && l.kind === 'SUPPLIER') ||
        (t === 'CUSTOMER' && l.kind === 'CUSTOMER') ||
        (t === 'EXPENSE' && l.nature === 'EXPENSE') ||
        (t === 'OTHER' && l.kind === 'GENERAL' && l.nature !== 'EXPENSE');
      return inTab && (!q || l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q));
    });
  });

  protected readonly editing = signal(false);
  protected readonly editId = signal<string | null>(null);
  private editLedger: AccLedger | null = null;
  protected form = this.blank('GENERAL');

  constructor() {
    this.accounts.groups().subscribe((res) => res.success && this.groups.set(res.data));
    this.load();
    const wanted = inject(ActivatedRoute).snapshot.queryParamMap.get('new');
    if (wanted === 'BANK' || wanted === 'CASH') setTimeout(() => this.startNew(wanted), 300);
  }

  protected kindLabel(kind: string): string {
    return KIND_LABEL[kind] ?? kind;
  }

  protected isParty(): boolean {
    return this.form.kind === 'SUPPLIER' || this.form.kind === 'CUSTOMER';
  }

  protected locked(): boolean {
    return !!this.editLedger && (this.editLedger.isSystem || this.isParty());
  }

  private load(): void {
    this.loading.set(true);
    this.accounts.ledgers({ includeInactive: true }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.ledgers.set(res.data);
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private groupIdByCode(code: string): string {
    return this.groups().find((g) => g.code === code)?.id ?? '';
  }

  private blank(kind: string) {
    return {
      name: '',
      kind,
      groupId: '',
      gstin: '',
      bankName: '',
      accountNumber: '',
      ifsc: '',
      branch: '',
      openingBalance: 0,
      openingType: 'DR' as 'DR' | 'CR',
      notes: '',
    };
  }

  protected onKind(kind: string): void {
    this.form.kind = kind;
    if (kind === 'BANK') this.form.groupId = this.groupIdByCode('BANK_ACCOUNTS');
    if (kind === 'CASH') this.form.groupId = this.groupIdByCode('CASH_IN_HAND');
  }

  protected startNew(kind: 'GENERAL' | 'BANK' | 'CASH'): void {
    this.editLedger = null;
    this.editId.set(null);
    this.form = this.blank(kind);
    this.form.groupId = this.groupIdByCode(kind === 'BANK' ? 'BANK_ACCOUNTS' : kind === 'CASH' ? 'CASH_IN_HAND' : 'INDIRECT_EXPENSES');
    this.editing.set(true);
  }

  protected startEdit(l: AccLedger): void {
    this.editLedger = l;
    this.editId.set(l.id);
    this.form = {
      name: l.name,
      kind: l.kind,
      groupId: l.groupId,
      gstin: l.gstin ?? '',
      bankName: l.bankName ?? '',
      accountNumber: l.accountNumber ?? '',
      ifsc: l.ifsc ?? '',
      branch: l.branch ?? '',
      openingBalance: Number(l.openingBalance),
      openingType: l.openingType,
      notes: l.notes ?? '',
    };
    this.editing.set(true);
  }

  protected save(): void {
    const f = this.form;
    if (!f.name.trim() || !f.groupId) return this.toast.error('Name and group are required.');
    const body: CreateAccLedgerBody = {
      name: f.name.trim(),
      groupId: f.groupId,
      kind: (this.isParty() ? 'GENERAL' : f.kind) as 'GENERAL',
      gstin: f.gstin || undefined,
      bankName: f.bankName || undefined,
      accountNumber: f.accountNumber || undefined,
      ifsc: f.ifsc || undefined,
      branch: f.branch || undefined,
      openingBalance: Number(f.openingBalance) || 0,
      openingType: f.openingType,
      notes: f.notes || undefined,
    };
    const id = this.editId();
    let request;
    if (id) {
      const { kind, groupId, name, ...rest } = body;
      request = this.accounts.updateLedger(id, this.locked() ? { ...rest, ...(this.isParty() ? {} : { name }) } : { ...rest, name, kind, groupId });
    } else {
      request = this.accounts.createLedger(body);
    }
    this.busy.set(true);
    request.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.toast.success('Ledger saved.');
        this.editing.set(false);
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected remove(l: AccLedger): void {
    confirmDialog(this.dialog, { title: 'Delete ledger', message: `Delete "${l.name}"? Only an unused ledger can be deleted.`, confirmLabel: 'Delete', danger: true }).subscribe((ok) => {
      if (!ok) return;
      this.accounts.deleteLedger(l.id).subscribe({
        next: (res) => {
          if (!res.success) return this.toast.error(res.error.message);
          this.toast.success('Ledger deleted.');
          this.load();
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
