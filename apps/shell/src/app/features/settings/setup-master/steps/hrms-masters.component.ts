import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { SALARY_COMPONENT_TYPES, createHolidaySchema, createSalaryComponentSchema } from '@pon/shared';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import { confirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../../shared/components/data-table/data-table-cell.directive';
import { DataTableComponent, type DataTableColumn, type DataTablePageEvent } from '../../../../shared/components/data-table/data-table.component';
import type { Holiday, SalaryComponent as SalaryComponentRow } from '../models/setup-master.models';
import { HrmsMasterService } from '../services/bespoke-master.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

type Entity = 'holidays' | 'salary-components';

/** Holiday / Salary Component — the HRMS module's real (non-lookup) masters. */
@Component({
  selector: 'app-hrms-masters',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatMenuModule, DataTableComponent, DataTableCellDirective, AutoCapitalizeDirective],
  templateUrl: './hrms-masters.component.html',
})
export class HrmsMastersComponent {
  private readonly service = inject(HrmsMasterService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);

  protected readonly entity = signal<Entity>('holidays');
  protected readonly loading = signal(false);
  protected readonly editing = signal<string | null | undefined>(undefined);
  protected readonly saving = signal(false);
  protected readonly page = signal(1);
  protected readonly salaryComponentTypes = SALARY_COMPONENT_TYPES;

  protected readonly holidayRows = signal<Holiday[]>([]);
  protected readonly holidayTotal = signal(0);
  protected readonly salaryComponentRows = signal<SalaryComponentRow[]>([]);
  protected readonly salaryComponentTotal = signal(0);

  protected readonly holidayColumns: DataTableColumn[] = [
    { key: 'name', label: 'Name' },
    { key: 'holidayDate', label: 'Date' },
    { key: 'isRecurringYearly', label: 'Recurring' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];
  protected readonly salaryComponentColumns: DataTableColumn[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Name' },
    { key: 'componentType', label: 'Type' },
    { key: 'flags', label: 'Flags' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];

  protected readonly holidayForm: FormGroup = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(150)]],
    holidayDate: ['', Validators.required],
    isRecurringYearly: [false],
    isActive: [true],
  });
  protected readonly salaryComponentForm: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    componentType: ['EARNING', Validators.required],
    isEmployerContribution: [false],
    isStatutory: [false],
    partOfPfWages: [false],
    partOfEsiWages: [false],
    proRataOnLop: [true],
    isTaxable: [true],
    displayOrder: [0],
    isActive: [true],
  });

  constructor() {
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
    if (this.entity() === 'holidays') this.holidayForm.reset({ name: '', holidayDate: '', isRecurringYearly: false, isActive: true });
    else {
      this.salaryComponentForm.reset({
        code: '', name: '', componentType: 'EARNING',
        isEmployerContribution: false, isStatutory: false, partOfPfWages: false, partOfEsiWages: false,
        proRataOnLop: true, isTaxable: true, displayOrder: 0, isActive: true,
      });
    }
    this.editing.set(null);
  }

  protected startEdit(row: Holiday | SalaryComponentRow, event?: Event): void {
    event?.stopPropagation();
    if (this.entity() === 'holidays') {
      const r = row as unknown as Holiday;
      this.holidayForm.reset({ name: r.name, holidayDate: r.holidayDate, isRecurringYearly: r.isRecurringYearly, isActive: r.isActive });
    } else {
      const r = row as unknown as SalaryComponentRow;
      this.salaryComponentForm.reset({
        code: r.code, name: r.name, componentType: r.componentType,
        isEmployerContribution: r.isEmployerContribution, isStatutory: r.isStatutory,
        partOfPfWages: r.partOfPfWages, partOfEsiWages: r.partOfEsiWages,
        proRataOnLop: r.proRataOnLop, isTaxable: r.isTaxable,
        displayOrder: r.displayOrder, isActive: r.isActive,
      });
    }
    this.editing.set(row.id);
  }

  protected cancelEdit(): void {
    this.editing.set(undefined);
  }

  protected submit(): void {
    if (this.entity() === 'holidays') this.submitHoliday();
    else this.submitSalaryComponent();
  }

  private submitHoliday(): void {
    const raw = this.holidayForm.getRawValue() as Record<string, unknown>;
    const validation = zodValidate(createHolidaySchema, raw);
    if (!validation.success) {
      applyZodErrors(this.holidayForm, validation.fieldErrors);
      this.holidayForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateHoliday(editingId, validation.data) : this.service.createHoliday(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Holiday updated.' : 'Holiday created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.holidayForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private submitSalaryComponent(): void {
    const raw = this.salaryComponentForm.getRawValue() as Record<string, unknown>;
    const validation = zodValidate(createSalaryComponentSchema, raw);
    if (!validation.success) {
      applyZodErrors(this.salaryComponentForm, validation.fieldErrors);
      this.salaryComponentForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateSalaryComponent(editingId, validation.data) : this.service.createSalaryComponent(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Salary component updated.' : 'Salary component created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.salaryComponentForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected remove(row: { id: string; name?: string; code?: string }, event: Event): void {
    event.stopPropagation();
    const label = row.name ?? row.code ?? 'this record';
    confirmDialog(this.dialog, {
      title: 'Delete record',
      message: `Delete "${label}"?`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      const request = this.entity() === 'holidays' ? this.service.deleteHoliday(row.id) : this.service.deleteSalaryComponent(row.id);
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
    const query = { page: this.page(), pageSize: 10 };
    if (this.entity() === 'holidays') {
      this.service.listHolidays(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.holidayRows.set(res.data.items);
            this.holidayTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    } else {
      this.service.listSalaryComponents(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.salaryComponentRows.set(res.data.items);
            this.salaryComponentTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    }
  }
}
