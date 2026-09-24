import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { LEAVE_ACCRUAL_METHODS, LEAVE_GENDERS, type LeaveAccrualMethod, type LeaveApplicableGender } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import type { LeaveType } from '../models/leave.models';
import { LeaveService } from '../services/leave.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface LeaveTypeDialogData {
  /** Null when creating. */
  type: LeaveType | null;
}

const ACCRUAL_LABEL: Record<LeaveAccrualMethod, string> = {
  ANNUAL_LUMP_SUM: 'Credited in full at the start of the year',
  MONTHLY_ACCRUAL: 'Earned month by month',
  NONE: 'No entitlement — granted case by case',
};

const GENDER_LABEL: Record<LeaveApplicableGender, string> = {
  ANY: 'Everyone',
  MALE: 'Male employees only',
  FEMALE: 'Female employees only',
};

/**
 * A leave type and its policy (spec §32).
 *
 * Nothing here defaults to a legally meaningful value. A new type arrives
 * unpaid, with no quota and no accrual, so whoever sets it up has to say what
 * the leave actually is rather than inheriting an assumption.
 */
@Component({
  selector: 'app-leave-type-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './leave-type-dialog.component.html',
})
export class LeaveTypeDialogComponent {
  protected readonly data = inject<LeaveTypeDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<LeaveTypeDialogComponent, boolean>);
  private readonly service = inject(LeaveService);

  protected readonly accrualMethods = LEAVE_ACCRUAL_METHODS;
  protected readonly genders = LEAVE_GENDERS;
  protected readonly accrualLabel = (m: LeaveAccrualMethod) => ACCRUAL_LABEL[m];
  protected readonly genderLabel = (g: LeaveApplicableGender) => GENDER_LABEL[g];

  private readonly existing = this.data.type;

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly code = signal(this.existing?.code ?? '');
  protected readonly name = signal(this.existing?.name ?? '');
  protected readonly description = signal(this.existing?.description ?? '');
  protected readonly isPaid = signal(this.existing?.isPaid ?? false);
  protected readonly accrualMethod = signal<LeaveAccrualMethod>(this.existing?.accrualMethod ?? 'NONE');
  protected readonly annualQuota = signal(Number(this.existing?.annualQuota ?? 0));
  protected readonly accrualPerMonth = signal(Number(this.existing?.accrualPerMonth ?? 0));
  protected readonly carryForwardAllowed = signal(this.existing?.carryForwardAllowed ?? false);
  protected readonly maxCarryForwardDays = signal(Number(this.existing?.maxCarryForwardDays ?? 0));
  protected readonly encashmentAllowed = signal(this.existing?.encashmentAllowed ?? false);
  protected readonly allowHalfDay = signal(this.existing?.allowHalfDay ?? true);
  protected readonly maxConsecutiveDays = signal(this.existing?.maxConsecutiveDays ?? 0);
  protected readonly minNoticeDays = signal(this.existing?.minNoticeDays ?? 0);
  protected readonly requiresDocument = signal(this.existing?.requiresDocument ?? false);
  protected readonly allowNegativeBalance = signal(this.existing?.allowNegativeBalance ?? false);
  protected readonly applicableAfterMonths = signal(this.existing?.applicableAfterMonths ?? 0);
  protected readonly applicableGender = signal<LeaveApplicableGender>(this.existing?.applicableGender ?? 'ANY');
  protected readonly sandwichWeeklyOff = signal(this.existing?.sandwichWeeklyOff ?? false);
  protected readonly isActive = signal(this.existing?.isActive ?? true);

  protected readonly isMonthly = computed(() => this.accrualMethod() === 'MONTHLY_ACCRUAL');
  protected readonly isAnnual = computed(() => this.accrualMethod() === 'ANNUAL_LUMP_SUM');

  /** A monthly rate that would overshoot the yearly cap is worth saying out loud. */
  protected readonly accrualNote = computed(() => {
    if (!this.isMonthly() || this.annualQuota() <= 0) return null;
    const yearly = Number(this.accrualPerMonth()) * 12;
    if (yearly <= this.annualQuota()) return null;
    return `At ${this.accrualPerMonth()} a month the quota of ${this.annualQuota()} is reached in ${Math.ceil(this.annualQuota() / Number(this.accrualPerMonth()))} months; the rest of the year accrues nothing.`;
  });

  protected readonly valid = computed(() => {
    if (!this.code().trim() || !this.name().trim()) return false;
    if (this.isAnnual() && this.annualQuota() <= 0) return false;
    if (this.isMonthly() && this.accrualPerMonth() <= 0) return false;
    if (!this.carryForwardAllowed() && this.maxCarryForwardDays() > 0) return false;
    return true;
  });

  protected onCarryForwardChange(value: boolean): void {
    this.carryForwardAllowed.set(value);
    // Clearing the cap with the toggle keeps the two from contradicting each
    // other, which the server would reject anyway.
    if (!value) this.maxCarryForwardDays.set(0);
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    const body = {
      code: this.code().trim(),
      name: this.name().trim(),
      description: this.description().trim() || null,
      isPaid: this.isPaid(),
      accrualMethod: this.accrualMethod(),
      annualQuota: Number(this.annualQuota()),
      accrualPerMonth: Number(this.accrualPerMonth()),
      carryForwardAllowed: this.carryForwardAllowed(),
      maxCarryForwardDays: Number(this.maxCarryForwardDays()),
      encashmentAllowed: this.encashmentAllowed(),
      allowHalfDay: this.allowHalfDay(),
      maxConsecutiveDays: Number(this.maxConsecutiveDays()),
      minNoticeDays: Number(this.minNoticeDays()),
      requiresDocument: this.requiresDocument(),
      allowNegativeBalance: this.allowNegativeBalance(),
      applicableAfterMonths: Number(this.applicableAfterMonths()),
      applicableGender: this.applicableGender(),
      sandwichWeeklyOff: this.sandwichWeeklyOff(),
      isActive: this.isActive(),
      sortOrder: this.existing?.sortOrder ?? 0,
    };

    const request = this.existing ? this.service.updateType(this.existing.id, body) : this.service.createType(body);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          return;
        }
        this.dialogRef.close(true);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.errorMessage.set(extractApiError(err).message);
      },
    });
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
