import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import type { Employee } from '../models/employee.models';
import type { ReimbursementClaim } from '../models/loan.models';
import { HrLoanService } from '../services/hr-loan.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface ReimbursementDialogData {
  employees: Employee[];
  /** Set when deciding an existing claim rather than raising a new one. */
  claim: ReimbursementClaim | null;
  decision?: 'APPROVED' | 'REJECTED';
}

/** Categories offered as suggestions, not a closed list — what a company reimburses varies. */
const SUGGESTED_CATEGORIES = ['Travel', 'Accommodation', 'Meals', 'Fuel', 'Telephone', 'Medical', 'Training', 'Other'];

/**
 * Raises an expense claim, or decides one (spec §41).
 *
 * One dialog for both because deciding a claim is mostly reading it back — and
 * the one field an approver adds, the amount actually allowed, belongs right
 * beside the amount claimed.
 */
@Component({
  selector: 'app-reimbursement-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './reimbursement-dialog.component.html',
})
export class ReimbursementDialogComponent {
  protected readonly data = inject<ReimbursementDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<ReimbursementDialogComponent, boolean>);
  private readonly service = inject(HrLoanService);

  protected readonly categories = SUGGESTED_CATEGORIES;
  protected readonly deciding = !!this.data.claim;
  protected readonly approving = this.data.decision === 'APPROVED';

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly employeeId = signal(this.data.employees[0]?.id ?? '');
  protected readonly category = signal('Travel');
  protected readonly expenseDate = signal(new Date().toLocaleDateString('en-CA'));
  protected readonly claimedAmount = signal(0);
  protected readonly description = signal('');
  protected readonly isTaxable = signal(this.data.claim?.isTaxable ?? false);

  /** Defaults to the full claim; an approver may cut it back. */
  protected readonly approvedAmount = signal(Number(this.data.claim?.claimedAmount ?? 0));
  protected readonly remarks = signal('');

  protected readonly claimedValue = computed(() => Number(this.data.claim?.claimedAmount ?? 0));
  protected readonly cutBack = computed(() => this.deciding && this.approving && Number(this.approvedAmount()) < this.claimedValue());

  protected readonly valid = computed(() => {
    if (this.deciding) {
      if (!this.approving) return true;
      const approved = Number(this.approvedAmount());
      return approved >= 0 && approved <= this.claimedValue();
    }
    return !!this.employeeId() && Number(this.claimedAmount()) > 0 && this.description().trim().length > 0 && !!this.category().trim();
  });

  protected employeeName(e: Employee): string {
    return `${e.employeeCode} — ${[e.firstName, e.lastName].filter(Boolean).join(' ')}`;
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    const done = {
      next: (res: { success: boolean; error?: { message: string } }) => {
        this.saving.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error?.message ?? 'Could not save the claim.');
          return;
        }
        this.dialogRef.close(true);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.errorMessage.set(extractApiError(err).message);
      },
    };

    if (this.deciding && this.data.claim) {
      this.service
        .decideReimbursement(this.data.claim.id, {
          decision: this.data.decision!,
          // Only sent on an approval; a rejection pays nothing by definition.
          ...(this.approving ? { approvedAmount: Number(this.approvedAmount()), isTaxable: this.isTaxable() } : {}),
          decisionRemarks: this.remarks().trim() || null,
        })
        .subscribe(done);
      return;
    }

    this.service
      .createReimbursement({
        employeeId: this.employeeId(),
        category: this.category().trim(),
        expenseDate: this.expenseDate(),
        claimedAmount: Number(this.claimedAmount()),
        description: this.description().trim(),
        documentId: null,
        isTaxable: this.isTaxable(),
      })
      .subscribe(done);
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
