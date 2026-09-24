import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { OVERTIME_BASES, type OvertimeBasis } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import type { OvertimeType } from '../models/request.models';
import { HrRequestService } from '../services/hr-request.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface OvertimeTypeDialogData {
  /** Null when creating. */
  type: OvertimeType | null;
}

const BASIS_LABEL: Record<OvertimeBasis, string> = {
  MULTIPLIER_OF_HOURLY: "Multiple of the employee's hourly rate",
  FLAT_PER_HOUR: 'Flat amount per hour',
};

/**
 * An overtime type and the rate it pays (spec §31).
 *
 * The rate is configuration, never a constant in the code. Statutory overtime
 * in India is commonly twice the ordinary rate, but that is a figure the
 * company states for itself — so the field ships at 1 and has to be set
 * deliberately rather than being assumed on anyone's behalf.
 */
@Component({
  selector: 'app-overtime-type-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './overtime-type-dialog.component.html',
})
export class OvertimeTypeDialogComponent {
  protected readonly data = inject<OvertimeTypeDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<OvertimeTypeDialogComponent, boolean>);
  private readonly service = inject(HrRequestService);

  protected readonly bases = OVERTIME_BASES;
  protected readonly basisLabel = (b: OvertimeBasis) => BASIS_LABEL[b];

  private readonly existing = this.data.type;

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly code = signal(this.existing?.code ?? '');
  protected readonly name = signal(this.existing?.name ?? '');
  protected readonly description = signal(this.existing?.description ?? '');
  protected readonly calculationBasis = signal<OvertimeBasis>(this.existing?.calculationBasis ?? 'MULTIPLIER_OF_HOURLY');
  protected readonly multiplier = signal(Number(this.existing?.multiplier ?? 1));
  protected readonly flatRatePerHour = signal(this.existing?.flatRatePerHour ? Number(this.existing.flatRatePerHour) : null);
  protected readonly maxMinutesPerDay = signal(this.existing?.maxMinutesPerDay ?? 0);
  protected readonly isDefault = signal(this.existing?.isDefault ?? false);
  protected readonly isActive = signal(this.existing?.isActive ?? true);

  protected readonly isMultiplier = computed(() => this.calculationBasis() === 'MULTIPLIER_OF_HOURLY');

  protected readonly valid = computed(() => {
    if (!this.code().trim() || !this.name().trim()) return false;
    if (this.isMultiplier()) return Number(this.multiplier()) > 0;
    const flat = this.flatRatePerHour();
    return flat !== null && Number(flat) > 0;
  });

  /** A multiplier of exactly 1 pays ordinary time, which is rarely the intent. */
  protected readonly flatRateNote = computed(() =>
    this.isMultiplier() && Number(this.multiplier()) === 1
      ? 'A multiplier of 1 pays overtime at the ordinary rate. Set it higher if overtime is meant to pay a premium.'
      : null,
  );

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    const body = {
      code: this.code().trim(),
      name: this.name().trim(),
      description: this.description().trim() || null,
      calculationBasis: this.calculationBasis(),
      multiplier: Number(this.multiplier()),
      flatRatePerHour: this.isMultiplier() ? null : Number(this.flatRatePerHour()),
      maxMinutesPerDay: Number(this.maxMinutesPerDay()),
      isDefault: this.isDefault(),
      isActive: this.isActive(),
      sortOrder: this.existing?.sortOrder ?? 0,
    };

    const request = this.existing
      ? this.service.updateOvertimeType(this.existing.id, body)
      : this.service.createOvertimeType(body);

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
