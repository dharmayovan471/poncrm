import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { createDriverSchema, createTransporterSchema, createVehicleSchema } from '@pon/shared';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import { confirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../../shared/components/data-table/data-table-cell.directive';
import { DataTableComponent, type DataTableColumn, type DataTablePageEvent } from '../../../../shared/components/data-table/data-table.component';
import type { Driver, Transporter, VehicleListRow } from '../models/setup-master.models';
import { LogisticsMasterService } from '../services/bespoke-master.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

type Entity = 'drivers' | 'vehicles' | 'transporters';

/** Driver / Vehicle / Transporter — the Logistics module's real (non-lookup) masters. */
@Component({
  selector: 'app-logistics-masters',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatMenuModule, DataTableComponent, DataTableCellDirective, AutoCapitalizeDirective],
  templateUrl: './logistics-masters.component.html',
})
export class LogisticsMastersComponent {
  private readonly service = inject(LogisticsMasterService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);

  protected readonly entity = signal<Entity>('drivers');
  protected readonly loading = signal(false);
  protected readonly editing = signal<string | null | undefined>(undefined);
  protected readonly saving = signal(false);

  protected readonly driverRows = signal<Driver[]>([]);
  protected readonly driverTotal = signal(0);
  protected readonly vehicleRows = signal<VehicleListRow[]>([]);
  protected readonly vehicleTotal = signal(0);
  protected readonly transporterRows = signal<Transporter[]>([]);
  protected readonly transporterTotal = signal(0);
  protected readonly page = signal(1);

  protected readonly driverColumns: DataTableColumn[] = [
    { key: 'name', label: 'Name' },
    { key: 'phone', label: 'Phone' },
    { key: 'licenseNumber', label: 'License No.' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];
  protected readonly vehicleColumns: DataTableColumn[] = [
    { key: 'vehicleNumber', label: 'Vehicle No.' },
    { key: 'driverName', label: 'Driver' },
    { key: 'capacity', label: 'Capacity' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];
  protected readonly transporterColumns: DataTableColumn[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Name' },
    { key: 'phone', label: 'Phone' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];

  protected readonly driverForm: FormGroup = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(150)]],
    licenseNumber: [''],
    phone: [''],
    isActive: [true],
  });
  protected readonly vehicleForm: FormGroup = this.fb.group({
    vehicleNumber: ['', [Validators.required, Validators.maxLength(30)]],
    capacity: [null],
    driverId: [''],
    isActive: [true],
  });
  protected readonly transporterForm: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    contactPerson: [''],
    phone: [''],
    email: [''],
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
    if (this.entity() === 'drivers') this.driverForm.reset({ name: '', licenseNumber: '', phone: '', isActive: true });
    if (this.entity() === 'vehicles') this.vehicleForm.reset({ vehicleNumber: '', capacity: null, driverId: '', isActive: true });
    if (this.entity() === 'transporters') this.transporterForm.reset({ code: '', name: '', contactPerson: '', phone: '', email: '', isActive: true });
    this.editing.set(null);
  }

  protected startEdit(row: Driver | VehicleListRow | Transporter, event?: Event): void {
    event?.stopPropagation();
    if (this.entity() === 'drivers') {
      const r = row as unknown as Driver;
      this.driverForm.reset({ name: r.name, licenseNumber: r.licenseNumber ?? '', phone: r.phone ?? '', isActive: r.isActive });
    } else if (this.entity() === 'vehicles') {
      const r = row as unknown as VehicleListRow;
      this.vehicleForm.reset({ vehicleNumber: r.vehicleNumber, capacity: r.capacity ? Number(r.capacity) : null, driverId: r.driverId ?? '', isActive: r.isActive });
    } else {
      const r = row as unknown as Transporter;
      this.transporterForm.reset({ code: r.code, name: r.name, contactPerson: r.contactPerson ?? '', phone: r.phone ?? '', email: r.email ?? '', isActive: r.isActive });
    }
    this.editing.set(row.id);
  }

  protected cancelEdit(): void {
    this.editing.set(undefined);
  }

  protected driverName(driverId: string | null): string {
    if (!driverId) return '—';
    return this.driverRows().find((d) => d.id === driverId)?.name ?? '—';
  }

  protected submit(): void {
    const entity = this.entity();
    if (entity === 'drivers') this.submitDriver();
    else if (entity === 'vehicles') this.submitVehicle();
    else this.submitTransporter();
  }

  private submitDriver(): void {
    const raw = this.driverForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { name: raw['name'], isActive: raw['isActive'] };
    if (raw['licenseNumber']) payload['licenseNumber'] = raw['licenseNumber'];
    if (raw['phone']) payload['phone'] = raw['phone'];
    const validation = zodValidate(createDriverSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.driverForm, validation.fieldErrors);
      this.driverForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateDriver(editingId, validation.data) : this.service.createDriver(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Driver updated.' : 'Driver created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.driverForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private submitVehicle(): void {
    const raw = this.vehicleForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { vehicleNumber: raw['vehicleNumber'], isActive: raw['isActive'] };
    if (raw['capacity'] !== null && raw['capacity'] !== '') payload['capacity'] = Number(raw['capacity']);
    if (raw['driverId']) payload['driverId'] = raw['driverId'];
    const validation = zodValidate(createVehicleSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.vehicleForm, validation.fieldErrors);
      this.vehicleForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateVehicle(editingId, validation.data) : this.service.createVehicle(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Vehicle updated.' : 'Vehicle created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.vehicleForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private submitTransporter(): void {
    const raw = this.transporterForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { code: raw['code'], name: raw['name'], isActive: raw['isActive'] };
    if (raw['contactPerson']) payload['contactPerson'] = raw['contactPerson'];
    if (raw['phone']) payload['phone'] = raw['phone'];
    if (raw['email']) payload['email'] = raw['email'];
    const validation = zodValidate(createTransporterSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.transporterForm, validation.fieldErrors);
      this.transporterForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateTransporter(editingId, validation.data) : this.service.createTransporter(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Transporter updated.' : 'Transporter created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.transporterForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected remove(row: { id: string; name?: string; code?: string; vehicleNumber?: string }, event: Event): void {
    event.stopPropagation();
    const label = row.name ?? row.vehicleNumber ?? row.code ?? 'this record';
    confirmDialog(this.dialog, {
      title: 'Delete record',
      message: `Delete "${label}"? Records already referencing it keep their link.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      const entity = this.entity();
      const request =
        entity === 'drivers' ? this.service.deleteDriver(row.id) : entity === 'vehicles' ? this.service.deleteVehicle(row.id) : this.service.deleteTransporter(row.id);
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
    const entity = this.entity();
    const query = { page: this.page(), pageSize: 10 };
    if (entity === 'drivers') {
      this.service.listDrivers(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.driverRows.set(res.data.items);
            this.driverTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    } else if (entity === 'vehicles') {
      this.service.listVehicles(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.vehicleRows.set(res.data.items);
            this.vehicleTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
      // Drivers are needed for the vehicle form's dropdown regardless of current entity tab.
      this.service.listDrivers({ page: 1, pageSize: 100, isActive: true }).subscribe((res) => {
        if (res.success) this.driverRows.set(res.data.items);
      });
    } else {
      this.service.listTransporters(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.transporterRows.set(res.data.items);
            this.transporterTotal.set(res.data.total);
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
