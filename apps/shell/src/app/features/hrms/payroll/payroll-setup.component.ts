import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { LOP_BASES, PERMISSIONS, STATUTORY_TYPES, type StatutoryTypeCode } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { PayrollSettings, StatutoryFormApplicability, StatutoryRate, StatutorySettings } from '../models/payroll.models';
import { PayrollService } from '../services/payroll.service';
import { StatutoryRateDialogComponent, type StatutoryRateDialogData } from './statutory-rate-dialog.component';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const BASIS_LABEL: Record<string, string> = {
  CALENDAR_DAYS: 'Calendar days — divide by the actual days in the month (28–31)',
  FIXED_30: 'Fixed 30 — every month divides by 30, so the day rate never moves',
  WORKING_DAYS: 'Working days — divide by the month’s working days, offs and holidays excluded',
};

const TYPE_LABEL: Record<StatutoryTypeCode, string> = {
  PF: 'Provident Fund',
  ESI: 'Employees’ State Insurance',
  PT: 'Professional Tax',
  TDS: 'Income Tax (TDS)',
  LWF: 'Labour Welfare Fund',
};

/**
 * Payroll setup (spec §31, §35).
 *
 * This is where the numbers that make payroll legal get entered. Nothing here
 * ships with a value: rates, ceilings and slabs differ by state and change by
 * legislation, so they are configuration, and the screen is explicit that a
 * deduction switched on without a rate will stop the payroll run rather than
 * quietly computing zero.
 */
@Component({
  selector: 'app-payroll-setup',
  imports: [BreadcrumbComponent,
    DatePipe,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    RouterLink, AutoCapitalizeDirective],
  templateUrl: './payroll-setup.component.html',
})
export class PayrollSetupComponent {
  private readonly service = inject(PayrollService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly bases = LOP_BASES;
  protected readonly statutoryTypes = STATUTORY_TYPES;
  protected readonly basisLabel = (b: string) => BASIS_LABEL[b] ?? b;
  protected readonly typeLabel = (t: StatutoryTypeCode) => TYPE_LABEL[t];

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly settings = signal<PayrollSettings | null>(null);
  protected readonly statutory = signal<StatutorySettings | null>(null);
  protected readonly rates = signal<StatutoryRate[]>([]);
  protected readonly forms = signal<StatutoryFormApplicability[]>([]);
  protected readonly editingForm = signal<string | null | undefined>(undefined);
  protected formEstablishmentType = '';
  protected formActName = '';
  protected formRuleReference = '';
  protected formCode = '';
  protected formName = '';
  protected formReportId = '';
  protected formDocumentType = '';
  protected formRequiredFieldsNote = '';
  protected formEffectiveFrom = '';
  protected formEffectiveTo = '';

  protected readonly lopBasis = signal('CALENDAR_DAYS');
  protected readonly netRounding = signal(1);
  protected readonly payrollDay = signal(1);

  protected readonly canManage = computed(() => this.permissions.has(PERMISSIONS.STATUTORY_MANAGE));
  protected readonly canProcess = computed(() => this.permissions.has(PERMISSIONS.PAYROLL_PROCESS));

  /** True when the tenant has never saved payroll settings — worth saying out loud. */
  protected readonly unconfigured = computed(() => this.settings()?.configured === false);

  /** The rate currently in force for each type, if any. */
  protected readonly currentRates = computed(() => {
    const map = new Map<StatutoryTypeCode, StatutoryRate>();
    for (const rate of this.rates()) {
      if (rate.effectiveTo === null) map.set(rate.statutoryType, rate);
    }
    return map;
  });

  /**
   * Deductions that are switched on but have no rate in force.
   *
   * This is exactly what the payroll run reports as a blocking error, so the
   * setup screen says it first, where it can be fixed.
   */
  protected readonly enabledWithoutRate = computed(() => {
    const s = this.statutory();
    if (!s) return [];
    const enabled: [boolean, StatutoryTypeCode][] = [
      [s.pfEnabled, 'PF'],
      [s.esiEnabled, 'ESI'],
      [s.ptEnabled, 'PT'],
      [s.tdsEnabled, 'TDS'],
      [s.lwfEnabled, 'LWF'],
    ];
    return enabled.filter(([on, type]) => on && !this.currentRates().has(type)).map(([, type]) => type);
  });

  protected readonly isEnabled = (type: StatutoryTypeCode): boolean => {
    const s = this.statutory();
    if (!s) return false;
    switch (type) {
      case 'PF': return s.pfEnabled;
      case 'ESI': return s.esiEnabled;
      case 'PT': return s.ptEnabled;
      case 'TDS': return s.tdsEnabled;
      case 'LWF': return s.lwfEnabled;
      default: return false;
    }
  };

  protected ratesFor(type: StatutoryTypeCode): StatutoryRate[] {
    return this.rates().filter((r) => r.statutoryType === type);
  }

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    forkJoin({
      settings: this.service.settings(),
      statutory: this.service.statutorySettings(),
      rates: this.service.rates(),
      forms: this.service.statutoryForms({ pageSize: 200 }),
    }).subscribe({
      next: (res) => {
        if (res.settings.success) {
          this.settings.set(res.settings.data);
          this.lopBasis.set(res.settings.data.lopBasis);
          this.netRounding.set(Number(res.settings.data.netRounding));
          this.payrollDay.set(res.settings.data.payrollDay);
        }
        if (res.statutory.success) this.statutory.set(res.statutory.data);
        if (res.rates.success) this.rates.set(res.rates.data.items);
        if (res.forms.success) this.forms.set(res.forms.data.items);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected saveSettings(): void {
    this.busy.set(true);
    this.service
      .updateSettings({ lopBasis: this.lopBasis() as never, netRounding: Number(this.netRounding()), payrollDay: Number(this.payrollDay()) })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success('Payroll settings saved.');
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected toggle(type: StatutoryTypeCode, value: boolean): void {
    const key = ({ PF: 'pfEnabled', ESI: 'esiEnabled', PT: 'ptEnabled', TDS: 'tdsEnabled', LWF: 'lwfEnabled' } as const)[type];
    this.busy.set(true);
    this.service.updateStatutorySettings({ [key]: value }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.statutory.set(res.data);
        this.toast.success(
          value && !this.currentRates().has(type)
            ? `${this.typeLabel(type)} switched on. Enter a rate before the next payroll run.`
            : `${this.typeLabel(type)} ${value ? 'switched on' : 'switched off'}.`,
        );
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected saveStateCode(value: string): void {
    this.busy.set(true);
    this.service.updateStatutorySettings({ defaultStateCode: value.trim() || null }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.statutory.set(res.data);
          this.toast.success('State saved. Professional tax and welfare fund rules follow it.');
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected addRate(type: StatutoryTypeCode): void {
    const data: StatutoryRateDialogData = {
      statutoryType: type,
      stateCode: this.statutory()?.defaultStateCode ?? null,
      current: this.currentRates().get(type) ?? null,
    };
    this.dialog
      .open(StatutoryRateDialogComponent, { data, width: '780px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success(`${this.typeLabel(type)} rate recorded.`);
        this.load();
      });
  }

  /* ---------------------- Statutory form applicability ---------------------- */

  protected startCreateForm(): void {
    this.formEstablishmentType = '';
    this.formActName = '';
    this.formRuleReference = '';
    this.formCode = '';
    this.formName = '';
    this.formReportId = '';
    this.formDocumentType = '';
    this.formRequiredFieldsNote = '';
    this.formEffectiveFrom = '';
    this.formEffectiveTo = '';
    this.editingForm.set(null);
  }

  protected startEditForm(row: StatutoryFormApplicability): void {
    this.formEstablishmentType = row.establishmentType;
    this.formActName = row.actName;
    this.formRuleReference = row.ruleReference ?? '';
    this.formCode = row.formCode;
    this.formName = row.formName;
    this.formReportId = row.reportId ?? '';
    this.formDocumentType = row.documentType ?? '';
    this.formRequiredFieldsNote = row.requiredFieldsNote ?? '';
    this.formEffectiveFrom = row.effectiveFrom;
    this.formEffectiveTo = row.effectiveTo ?? '';
    this.editingForm.set(row.id);
  }

  protected cancelEditForm(): void {
    this.editingForm.set(undefined);
  }

  protected submitForm(): void {
    if (!this.formEstablishmentType.trim() || !this.formActName.trim() || !this.formCode.trim() || !this.formName.trim() || !this.formEffectiveFrom) {
      this.toast.error('Establishment type, act, form code, form name and effective date are all required.');
      return;
    }
    const payload = {
      establishmentType: this.formEstablishmentType.trim(),
      actName: this.formActName.trim(),
      ruleReference: this.formRuleReference.trim() || undefined,
      formCode: this.formCode.trim(),
      formName: this.formName.trim(),
      reportId: this.formReportId.trim() || undefined,
      documentType: this.formDocumentType.trim() || undefined,
      requiredFieldsNote: this.formRequiredFieldsNote.trim() || undefined,
      effectiveFrom: this.formEffectiveFrom,
      effectiveTo: this.formEffectiveTo || undefined,
      isActive: true,
    };
    const editingId = this.editingForm();
    this.busy.set(true);
    const request = editingId ? this.service.updateStatutoryForm(editingId, payload) : this.service.createStatutoryForm(payload);
    request.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Statutory form updated.' : 'Statutory form added.');
          this.editingForm.set(undefined);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected removeForm(row: StatutoryFormApplicability): void {
    confirmDialog(this.dialog, { title: 'Remove statutory form', message: `Remove "${row.formName}" (${row.formCode})?`, confirmLabel: 'Remove', danger: true }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.service.deleteStatutoryForm(row.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Removed.'); this.load(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  protected isFormInForce(row: StatutoryFormApplicability): boolean {
    const today = new Date().toISOString().slice(0, 10);
    return row.isActive && row.effectiveFrom <= today && (row.effectiveTo === null || row.effectiveTo >= today);
  }
}
