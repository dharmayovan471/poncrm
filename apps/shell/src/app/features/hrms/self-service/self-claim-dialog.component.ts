import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { SelfServiceService } from '../services/self-service.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

/** Suggestions, not a closed list — what a company reimburses varies too much to enumerate. */
const SUGGESTED_CATEGORIES = ['Travel', 'Accommodation', 'Meals', 'Fuel', 'Telephone', 'Medical', 'Training', 'Other'];

/**
 * Raising one's own expense claim (spec §45).
 *
 * Whether the expense is taxable is settled at approval, not here — it is a
 * decision about the expense, and it is not the claimant's to make.
 */
@Component({
  selector: 'app-self-claim-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './self-claim-dialog.component.html',
})
export class SelfClaimDialogComponent {
  private readonly dialogRef = inject(MatDialogRef<SelfClaimDialogComponent, boolean>);
  private readonly service = inject(SelfServiceService);

  protected readonly categories = SUGGESTED_CATEGORIES;

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly category = signal('Travel');
  protected readonly expenseDate = signal(new Date().toLocaleDateString('en-CA'));
  protected readonly claimedAmount = signal(0);
  protected readonly description = signal('');

  protected readonly valid = computed(
    () => !!this.category().trim() && Number(this.claimedAmount()) > 0 && this.description().trim().length > 0,
  );

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service
      .raiseClaim({
        category: this.category().trim(),
        expenseDate: this.expenseDate(),
        claimedAmount: Number(this.claimedAmount()),
        description: this.description().trim(),
        documentId: null,
      })
      .subscribe({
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
