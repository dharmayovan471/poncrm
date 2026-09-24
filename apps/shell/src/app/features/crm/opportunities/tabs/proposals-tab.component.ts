import { DatePipe } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';

import { confirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { HasPermissionDirective } from '../../../../core/auth/has-permission.directive';
import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import type { ProposalDetail, ProposalListRow, ProposalStatus } from '../../../sales/models/sales.models';
import { ProposalService } from '../../../sales/services/sales.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  PREPARED: 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  INTERNAL_REVIEW: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  SUBMITTED: 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  CUSTOMER_REVIEW: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  NEGOTIATION: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  ACCEPTED: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300',
  EXPIRED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  CONVERTED: 'bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300',
};

const NEXT_STATUSES: Record<ProposalStatus, ProposalStatus[]> = {
  DRAFT: ['PREPARED'],
  PREPARED: ['INTERNAL_REVIEW', 'SUBMITTED'],
  INTERNAL_REVIEW: ['SUBMITTED'],
  SUBMITTED: ['CUSTOMER_REVIEW', 'REJECTED', 'EXPIRED'],
  CUSTOMER_REVIEW: ['NEGOTIATION', 'ACCEPTED', 'REJECTED'],
  NEGOTIATION: ['ACCEPTED', 'REJECTED'],
  ACCEPTED: ['CONVERTED'],
  REJECTED: [],
  EXPIRED: [],
  CONVERTED: [],
};

/** Proposal 360 inside Opportunity 360 — spec §10/§11/§12: list, create, version, and move through status. */
@Component({
  selector: 'app-proposals-tab',
  imports: [DatePipe, RouterLink, ReactiveFormsModule, HasPermissionDirective, MatButtonModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './proposals-tab.component.html',
})
export class ProposalsTabComponent implements OnChanges {
  @Input() opportunityId!: string;

  private readonly proposalService = inject(ProposalService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  protected readonly loading = signal(false);
  protected readonly proposals = signal<ProposalListRow[]>([]);
  protected readonly statusStyle = (status: string) => STATUS_STYLES[status] ?? STATUS_STYLES['DRAFT'];
  protected readonly nextStatuses = (status: ProposalStatus) => NEXT_STATUSES[status] ?? [];

  protected readonly creating = signal(false);
  protected readonly saving = signal(false);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly selected = signal<ProposalDetail | null>(null);
  protected readonly selectedLoading = signal(false);

  protected readonly createForm: FormGroup = this.fb.group({
    executiveSummary: [''],
    customerRequirement: [''],
    solutionDescription: [''],
    commercialSummary: [''],
  });

  protected readonly versionForm: FormGroup = this.fb.group({
    reason: ['', Validators.required],
    solutionDescription: [''],
    implementationPlan: [''],
    commercialSummary: [''],
  });

  ngOnChanges(): void {
    if (this.opportunityId) this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.proposalService.list({ opportunityId: this.opportunityId, pageSize: 50 }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.proposals.set(res.data.items);
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected startCreate(): void {
    this.creating.set(true);
  }

  protected cancelCreate(): void {
    this.creating.set(false);
    this.createForm.reset();
  }

  protected submitCreate(): void {
    const raw = this.createForm.getRawValue() as Record<string, string>;
    const payload: Record<string, unknown> = { opportunityId: this.opportunityId };
    for (const [key, value] of Object.entries(raw)) if (value) payload[key] = value;

    this.saving.set(true);
    this.proposalService.create(payload as never).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`Proposal ${res.data.proposalNumber} created.`);
          this.creating.set(false);
          this.createForm.reset();
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected openProposal(id: string): void {
    if (this.selectedId() === id) {
      this.selectedId.set(null);
      this.selected.set(null);
      return;
    }
    this.selectedId.set(id);
    this.fetchSelected(id);
  }

  private fetchSelected(id: string): void {
    this.selectedLoading.set(true);
    this.proposalService.get(id).subscribe({
      next: (res) => {
        this.selectedLoading.set(false);
        if (res.success) {
          this.selected.set(res.data);
          const active = res.data.versions.find((v) => v.status === 'ACTIVE');
          this.versionForm.patchValue({
            reason: '',
            solutionDescription: active?.snapshot.solutionDescription ?? '',
            implementationPlan: active?.snapshot.implementationPlan ?? '',
            commercialSummary: active?.snapshot.commercialSummary ?? '',
          });
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.selectedLoading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected submitVersion(): void {
    const id = this.selectedId();
    if (!id || this.versionForm.invalid) {
      this.versionForm.markAllAsTouched();
      return;
    }
    const raw = this.versionForm.getRawValue() as Record<string, string>;
    const payload: Record<string, unknown> = { reason: raw['reason'] };
    for (const key of ['solutionDescription', 'implementationPlan', 'commercialSummary']) {
      if (raw[key]) payload[key] = raw[key];
    }

    this.saving.set(true);
    this.proposalService.createVersion(id, payload as never).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`Version ${res.data.versionNumber} created.`);
          this.load();
          this.fetchSelected(id);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  /**
   * Raises a priced quotation from this proposal. The lines come from the
   * opportunity's CRM products, priced by the pricing engine — the server
   * refuses with a clear message if there are none to quote.
   */
  protected convertToQuotation(id: string, proposalNumber: string): void {
    confirmDialog(this.dialog, {
      title: `Convert ${proposalNumber} to a quotation?`,
      message:
        "A draft quotation will be raised from this opportunity's CRM products, priced for this customer. The proposal is then marked converted.",
      confirmLabel: 'Convert',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.saving.set(true);
      this.proposalService.convertToQuotation(id, { quotationDate: new Date().toISOString().slice(0, 10) }).subscribe({
        next: (res) => {
          this.saving.set(false);
          if (res.success) {
            const { quotation, linesQuoted, linesSkipped, linesWithoutPrice } = res.data;
            this.toast.success(
              `Quotation ${quotation.quotationNumber} raised from ${linesQuoted} product(s)` +
                (linesSkipped ? ` — ${linesSkipped} requirement(s) skipped for having no product or quantity.` : '.'),
            );
            // A line the pricing engine had no rate for lands at zero. Say so
            // loudly rather than let a quotation of zeroes go out unnoticed.
            if (linesWithoutPrice) {
              this.toast.error(
                `${linesWithoutPrice} line(s) have no price for this customer and were set to 0 — set the rates before sending.`,
              );
            }
            void this.router.navigate(['/sales/quotations', quotation.id]);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected decide(id: string, status: ProposalStatus): void {
    this.saving.set(true);
    this.proposalService.decide(id, { status }).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`Proposal marked ${status.replaceAll('_', ' ').toLowerCase()}.`);
          this.load();
          if (this.selectedId() === id) this.selected.set(res.data);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
