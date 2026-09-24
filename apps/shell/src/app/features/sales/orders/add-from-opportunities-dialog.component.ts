import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { forkJoin, of, type Observable } from 'rxjs';

import type { Opportunity } from '../../crm/models/opportunity.models';
import { OpportunityService } from '../../crm/services/opportunity.service';
import { ProductRequirementService } from '../../crm/services/product-requirement.service';

export interface AddFromOpportunitiesDialogData {
  customerId: string;
  customerName: string;
}

export interface OpportunityOrderLine {
  productId: string;
  description?: string;
  quantity: number;
  unitRate: number;
}

export interface AddFromOpportunitiesResult {
  opportunityIds: string[];
  lines: OpportunityOrderLine[];
}

/**
 * Consolidates several of one customer's open enquiries into a single order.
 *
 * Only requirement lines that name an actual product can become order lines —
 * a line still recorded as just a product *type* has no price or stock item
 * behind it, so those are reported as skipped rather than silently dropped.
 */
@Component({
  selector: 'app-add-from-opportunities-dialog',
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatProgressSpinnerModule],
  template: `
    <h2 mat-dialog-title>Add lines from enquiries</h2>
    <mat-dialog-content>
      <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
        Open enquiries for {{ data.customerName }}. Everything you tick is pulled into this one order and linked to it,
        so each enquiry can be traced from the order and vice versa.
      </p>

      @if (loading()) {
        <div class="flex items-center gap-2 py-6 text-sm text-gray-500">
          <mat-spinner diameter="18" />
          Loading enquiries...
        </div>
      } @else if (opportunities().length === 0) {
        <p class="py-4 text-sm text-gray-500 dark:text-gray-400">
          This customer has no open enquiries to draw from.
        </p>
      } @else {
        <div class="flex flex-col gap-1">
          @for (opp of opportunities(); track opp.id) {
            <label class="flex items-start gap-2 rounded-theme border border-gray-100 px-3 py-2 text-sm dark:border-gray-800">
              <input type="checkbox" class="mt-1" [checked]="isSelected(opp.id)" (change)="toggle(opp.id)" />
              <span class="flex flex-col">
                <span class="font-medium text-gray-900 dark:text-gray-100">{{ opp.opportunityNumber }} — {{ opp.opportunityName }}</span>
                <span class="text-xs text-gray-500 dark:text-gray-400">
                  {{ opp.stageName }} &middot; expected {{ opp.expectedValue }}
                </span>
              </span>
            </label>
          }
        </div>
      }

      @if (loadingLines()) {
        <div class="mt-3 flex items-center gap-2 text-sm text-gray-500">
          <mat-spinner diameter="16" />
          Reading requirement lines...
        </div>
      } @else if (selected().length > 0) {
        <p class="mt-3 text-sm">
          <span class="font-medium">{{ lines().length }}</span> line{{ lines().length === 1 ? '' : 's' }} will be added.
          @if (skipped() > 0) {
            <span class="text-amber-600 dark:text-amber-400">
              {{ skipped() }} requirement{{ skipped() === 1 ? '' : 's' }} skipped — no product selected on them yet.
            </span>
          }
        </p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button type="button" class="btn-secondary" (click)="cancel()">Cancel</button>
      <button type="button" class="btn-primary" [disabled]="lines().length === 0 || loadingLines()" (click)="confirm()">
        Add {{ lines().length }} line{{ lines().length === 1 ? '' : 's' }}
      </button>
    </mat-dialog-actions>
  `,
})
export class AddFromOpportunitiesDialogComponent {
  protected readonly data = inject<AddFromOpportunitiesDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<AddFromOpportunitiesDialogComponent, AddFromOpportunitiesResult | null>);
  private readonly opportunityService = inject(OpportunityService);
  private readonly requirementService = inject(ProductRequirementService);

  protected readonly opportunities = signal<Opportunity[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadingLines = signal(false);
  protected readonly selected = signal<string[]>([]);
  protected readonly lines = signal<OpportunityOrderLine[]>([]);
  protected readonly skipped = signal(0);

  protected isSelected(id: string): boolean {
    return this.selected().includes(id);
  }

  constructor() {
    this.opportunityService.list({ customerId: this.data.customerId, openOnly: true, pageSize: 100 }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.opportunities.set(res.data.items);
      },
      error: () => this.loading.set(false),
    });
  }

  protected toggle(id: string): void {
    this.selected.update((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    this.refreshLines();
  }

  /** Re-reads every selected enquiry's lines — cheap, and always in step with the ticks. */
  private refreshLines(): void {
    const ids = this.selected();
    if (ids.length === 0) {
      this.lines.set([]);
      this.skipped.set(0);
      return;
    }

    this.loadingLines.set(true);
    forkJoin(ids.map((id) => this.requirementService.listForOpportunity(id))).subscribe({
      next: (responses) => {
        this.loadingLines.set(false);
        const lines: OpportunityOrderLine[] = [];
        let skipped = 0;
        for (const res of responses) {
          if (!res.success) continue;
          for (const requirement of res.data) {
            if (!requirement.productId) {
              skipped += 1;
              continue;
            }
            lines.push({
              productId: requirement.productId,
              description: requirement.description ?? undefined,
              quantity: Number(requirement.quantity ?? 1) || 1,
              unitRate: Number(requirement.estimatedUnitPrice ?? 0) || 0,
            });
          }
        }
        this.lines.set(lines);
        this.skipped.set(skipped);
      },
      error: () => this.loadingLines.set(false),
    });
  }

  protected cancel(): void {
    this.ref.close(null);
  }

  protected confirm(): void {
    if (this.lines().length === 0) return;
    this.ref.close({ opportunityIds: this.selected(), lines: this.lines() });
  }
}

export function addFromOpportunitiesDialog(
  dialog: MatDialog,
  data: AddFromOpportunitiesDialogData,
): Observable<AddFromOpportunitiesResult | null> {
  if (!data.customerId) return of(null);
  return dialog.open(AddFromOpportunitiesDialogComponent, { data, width: '560px' }).afterClosed();
}
