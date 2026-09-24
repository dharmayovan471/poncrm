import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { ACCOUNT_TYPES, createBankAccountSchema, createBankSchema, createChartOfAccountSchema, createTdsRateSchema } from '@pon/shared';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import { confirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../../shared/components/data-table/data-table-cell.directive';
import { DataTableComponent, type DataTableColumn, type DataTablePageEvent } from '../../../../shared/components/data-table/data-table.component';
import { MasterRegistryService } from '../services/master-registry.service';
import type { Bank, BankAccountListRow, ChartOfAccountListRow, MasterRow, TdsRate } from '../models/setup-master.models';
import { FinanceMasterService } from '../services/bespoke-master.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

type Entity = 'chart-of-accounts' | 'tds-rates' | 'banks' | 'bank-accounts';

/** Chart of Accounts / TDS Rate / Bank / Bank Account — the Finance module's real (non-lookup) masters. */
@Component({
  selector: 'app-finance-masters',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatMenuModule, DataTableComponent, DataTableCellDirective, AutoCapitalizeDirective],
  templateUrl: './finance-masters.component.html',
})
export class FinanceMastersComponent {
  private readonly service = inject(FinanceMasterService);
  private readonly registry = inject(MasterRegistryService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);

  protected readonly entity = signal<Entity>('chart-of-accounts');
  protected readonly loading = signal(false);
  protected readonly editing = signal<string | null | undefined>(undefined);
  protected readonly saving = signal(false);
  protected readonly page = signal(1);
  protected readonly accountTypes = ACCOUNT_TYPES;

  protected readonly accountGroups = signal<MasterRow[]>([]);
  protected readonly accountRows = signal<ChartOfAccountListRow[]>([]);
  protected readonly accountTotal = signal(0);
  protected readonly tdsRows = signal<TdsRate[]>([]);
  protected readonly tdsTotal = signal(0);
  protected readonly bankRows = signal<Bank[]>([]);
  protected readonly bankTotal = signal(0);
  protected readonly bankAccountRows = signal<BankAccountListRow[]>([]);
  protected readonly bankAccountTotal = signal(0);

  protected readonly parentAccountOptions = computed(() => {
    const currentId = this.editing();
    return this.accountRows().filter((row) => row.id !== currentId && !row.parentId);
  });

  protected readonly accountColumns: DataTableColumn[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Name' },
    { key: 'accountType', label: 'Type' },
    { key: 'accountGroupName', label: 'Group' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];
  protected readonly tdsColumns: DataTableColumn[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Name' },
    { key: 'section', label: 'Section' },
    { key: 'ratePercent', label: 'Rate %' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];
  protected readonly bankColumns: DataTableColumn[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Name' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];
  protected readonly bankAccountColumns: DataTableColumn[] = [
    { key: 'bankName', label: 'Bank' },
    { key: 'accountNumber', label: 'Account No.' },
    { key: 'ifsc', label: 'IFSC' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];

  protected readonly accountForm: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    accountType: ['ASSET', Validators.required],
    accountGroupId: [''],
    parentId: [''],
    isActive: [true],
  });
  protected readonly tdsForm: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    section: [''],
    ratePercent: [0],
    isActive: [true],
  });
  protected readonly bankForm: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    isActive: [true],
  });
  protected readonly bankAccountForm: FormGroup = this.fb.group({
    bankId: ['', Validators.required],
    accountNumber: ['', [Validators.required, Validators.maxLength(50)]],
    ifsc: [''],
    branch: [''],
    isActive: [true],
  });

  constructor() {
    this.registry.list('account-groups', { page: 1, pageSize: 100, isActive: true }).subscribe((res) => {
      if (res.success) this.accountGroups.set(res.data.items);
    });
    this.load();
  }

  protected fieldError = fieldError;

  protected switchEntity(entity: Entity): void {
    this.entity.set(entity);
    this.editing.set(undefined);
    this.page.set(1);
    this.load();
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.load();
  }

  protected startCreate(): void {
    const e = this.entity();
    if (e === 'chart-of-accounts') this.accountForm.reset({ code: '', name: '', accountType: 'ASSET', accountGroupId: '', parentId: '', isActive: true });
    else if (e === 'tds-rates') this.tdsForm.reset({ code: '', name: '', section: '', ratePercent: 0, isActive: true });
    else if (e === 'banks') this.bankForm.reset({ code: '', name: '', isActive: true });
    else this.bankAccountForm.reset({ bankId: '', accountNumber: '', ifsc: '', branch: '', isActive: true });
    this.editing.set(null);
  }

  protected startEdit(row: ChartOfAccountListRow | TdsRate | Bank | BankAccountListRow, event?: Event): void {
    event?.stopPropagation();
    const e = this.entity();
    if (e === 'chart-of-accounts') {
      const r = row as unknown as ChartOfAccountListRow;
      this.accountForm.reset({ code: r.code, name: r.name, accountType: r.accountType, accountGroupId: r.accountGroupId ?? '', parentId: r.parentId ?? '', isActive: r.isActive });
    } else if (e === 'tds-rates') {
      const r = row as unknown as TdsRate;
      this.tdsForm.reset({ code: r.code, name: r.name, section: r.section ?? '', ratePercent: Number(r.ratePercent), isActive: r.isActive });
    } else if (e === 'banks') {
      const r = row as unknown as Bank;
      this.bankForm.reset({ code: r.code, name: r.name, isActive: r.isActive });
    } else {
      const r = row as unknown as BankAccountListRow;
      this.bankAccountForm.reset({ bankId: r.bankId, accountNumber: r.accountNumber, ifsc: r.ifsc ?? '', branch: r.branch ?? '', isActive: r.isActive });
    }
    this.editing.set(row.id);
  }

  protected cancelEdit(): void {
    this.editing.set(undefined);
  }

  protected submit(): void {
    const e = this.entity();
    if (e === 'chart-of-accounts') this.submitAccount();
    else if (e === 'tds-rates') this.submitTds();
    else if (e === 'banks') this.submitBank();
    else this.submitBankAccount();
  }

  private submitAccount(): void {
    const raw = this.accountForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { code: raw['code'], name: raw['name'], accountType: raw['accountType'], isActive: raw['isActive'] };
    if (raw['accountGroupId']) payload['accountGroupId'] = raw['accountGroupId'];
    if (raw['parentId']) payload['parentId'] = raw['parentId'];
    const validation = zodValidate(createChartOfAccountSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.accountForm, validation.fieldErrors);
      this.accountForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateChartOfAccount(editingId, validation.data) : this.service.createChartOfAccount(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Account updated.' : 'Account created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.accountForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private submitTds(): void {
    const raw = this.tdsForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { code: raw['code'], name: raw['name'], ratePercent: Number(raw['ratePercent']) || 0, isActive: raw['isActive'] };
    if (raw['section']) payload['section'] = raw['section'];
    const validation = zodValidate(createTdsRateSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.tdsForm, validation.fieldErrors);
      this.tdsForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateTdsRate(editingId, validation.data) : this.service.createTdsRate(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'TDS rate updated.' : 'TDS rate created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.tdsForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private submitBank(): void {
    const raw = this.bankForm.getRawValue() as Record<string, unknown>;
    const validation = zodValidate(createBankSchema, raw);
    if (!validation.success) {
      applyZodErrors(this.bankForm, validation.fieldErrors);
      this.bankForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateBank(editingId, validation.data) : this.service.createBank(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Bank updated.' : 'Bank created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.bankForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private submitBankAccount(): void {
    const raw = this.bankAccountForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { bankId: raw['bankId'], accountNumber: raw['accountNumber'], isActive: raw['isActive'] };
    if (raw['ifsc']) payload['ifsc'] = raw['ifsc'];
    if (raw['branch']) payload['branch'] = raw['branch'];
    const validation = zodValidate(createBankAccountSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.bankAccountForm, validation.fieldErrors);
      this.bankAccountForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateBankAccount(editingId, validation.data) : this.service.createBankAccount(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Bank account updated.' : 'Bank account created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.bankAccountForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected remove(row: { id: string; name?: string; code?: string; accountNumber?: string }, event: Event): void {
    event.stopPropagation();
    const label = row.name ?? row.accountNumber ?? row.code ?? 'this record';
    confirmDialog(this.dialog, {
      title: 'Delete record',
      message: `Delete "${label}"? Records already referencing it keep their link.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      const e = this.entity();
      const request =
        e === 'chart-of-accounts'
          ? this.service.deleteChartOfAccount(row.id)
          : e === 'tds-rates'
            ? this.service.deleteTdsRate(row.id)
            : e === 'banks'
              ? this.service.deleteBank(row.id)
              : this.service.deleteBankAccount(row.id);
      request.subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Deleted.');
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  private load(): void {
    this.loading.set(true);
    const e = this.entity();
    const query = { page: this.page(), pageSize: 10 };
    if (e === 'chart-of-accounts') {
      this.service.listChartOfAccounts(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.accountRows.set(res.data.items);
            this.accountTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    } else if (e === 'tds-rates') {
      this.service.listTdsRates(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.tdsRows.set(res.data.items);
            this.tdsTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    } else if (e === 'banks') {
      this.service.listBanks(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.bankRows.set(res.data.items);
            this.bankTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    } else {
      this.service.listBankAccounts(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.bankAccountRows.set(res.data.items);
            this.bankAccountTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
      this.service.listBanks({ page: 1, pageSize: 100, isActive: true }).subscribe((res) => {
        if (res.success) this.bankRows.set(res.data.items);
      });
    }
  }
}
