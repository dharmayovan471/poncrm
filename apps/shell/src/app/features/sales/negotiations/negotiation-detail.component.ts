import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { NegotiationDetail } from '../models/sales.models';
import { NegotiationService } from '../services/sales.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const EVENT_LABELS: Record<string, string> = {
  CREATED: 'Negotiation opened',
  CUSTOMER_REQUEST: 'Customer request logged',
  COUNTER_OFFER: 'Our counter-offer',
  CUSTOMER_COUNTER: 'Customer counter-offer',
  APPROVAL_REQUESTED: 'Sent for approval',
  APPROVAL_DECISION: 'Approval decision',
  ACCEPTED: 'Customer accepted',
  REJECTED: 'Rejected',
  CLOSED: 'Closed',
  NOTE: 'Note',
};

/**
 * Full negotiation record — timeline (spec §6), approval (spec §7) and
 * acceptance (spec §8), all on one page. A negotiation is read and acted on
 * in one continuous sitting far more often than it's merely glanced at, so a
 * single detail page suits it better than the tabbed shape used elsewhere.
 */
@Component({
  selector: 'app-negotiation-detail',
  imports: [DatePipe, RouterLink, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './negotiation-detail.component.html',
})
export class NegotiationDetailComponent {
  private readonly negotiationService = inject(NegotiationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);

  protected readonly negotiationId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly actionBusy = signal(false);
  protected readonly negotiation = signal<NegotiationDetail | null>(null);

  protected readonly eventLabel = (type: string) => EVENT_LABELS[type] ?? type;

  protected readonly isOpen = computed(() => ['OPEN', 'UNDER_DISCUSSION', 'CUSTOMER_COUNTER_OFFER'].includes(this.negotiation()?.status ?? ''));
  protected readonly canRequestApproval = computed(() => this.isOpen());
  protected readonly canDecideApproval = computed(() => this.negotiation()?.status === 'INTERNAL_REVIEW');
  protected readonly canAccept = computed(() => {
    const n = this.negotiation();
    if (!n) return false;
    if (n.status === 'APPROVED') return true;
    return this.isOpen() && n.requiredApprovalLevels === 0;
  });
  protected readonly canClose = computed(() => {
    const status = this.negotiation()?.status;
    return status !== undefined && !['ACCEPTED', 'CLOSED'].includes(status);
  });

  protected readonly eventForm: FormGroup = this.fb.group({
    eventType: ['COUNTER_OFFER', Validators.required],
    amount: [''],
    notes: [''],
  });
  protected readonly acceptForm: FormGroup = this.fb.group({
    finalPrice: ['', [Validators.required, Validators.min(0)]],
    reason: ['Final negotiated terms', Validators.required],
    remarks: [''],
  });
  protected readonly decideForm: FormGroup = this.fb.group({
    decision: ['APPROVED', Validators.required],
    comments: [''],
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.negotiationService.get(this.negotiationId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.negotiation.set(res.data);
        this.acceptForm.patchValue({ finalPrice: Number(res.data.proposedPrice ?? res.data.customerExpectedPrice ?? res.data.currentOffer) });
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected recordEvent(): void {
    const raw = this.eventForm.getRawValue() as { eventType: 'COUNTER_OFFER' | 'CUSTOMER_COUNTER' | 'CUSTOMER_REQUEST' | 'NOTE'; amount: string; notes: string };
    const payload: Record<string, unknown> = { eventType: raw.eventType };
    if (raw.amount !== '') payload['amount'] = Number(raw.amount);
    if (raw.notes) payload['notes'] = raw.notes;

    this.actionBusy.set(true);
    this.negotiationService.recordEvent(this.negotiationId, payload as never).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (res.success) {
          this.eventForm.reset({ eventType: 'COUNTER_OFFER', amount: '', notes: '' });
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.actionBusy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected requestApproval(): void {
    this.actionBusy.set(true);
    this.negotiationService.requestApproval(this.negotiationId).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (res.success) {
          this.toast.success(res.data.status === 'APPROVED' ? 'No approval band applies — auto-approved.' : 'Sent for approval.');
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.actionBusy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected decideApproval(): void {
    const raw = this.decideForm.getRawValue() as { decision: 'APPROVED' | 'REJECTED'; comments: string };
    this.actionBusy.set(true);
    this.negotiationService.decideApproval(this.negotiationId, { decision: raw.decision, comments: raw.comments || undefined }).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (res.success) {
          this.toast.success(`Decision recorded: ${raw.decision}.`);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.actionBusy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected accept(): void {
    if (this.acceptForm.invalid) {
      this.acceptForm.markAllAsTouched();
      return;
    }
    const raw = this.acceptForm.getRawValue() as { finalPrice: string; reason: string; remarks: string };
    confirmDialog(this.dialog, {
      title: 'Accept negotiation',
      message: `Create the final quotation revision at ${raw.finalPrice}? This closes the negotiation.`,
      confirmLabel: 'Accept',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.actionBusy.set(true);
      this.negotiationService.accept(this.negotiationId, { finalPrice: Number(raw.finalPrice), reason: raw.reason, remarks: raw.remarks || undefined }).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.toast.success(`Accepted — Rev ${String(res.data.revision.revisionNumber).padStart(2, '0')} created on the quotation.`);
            void this.router.navigate(['/sales/quotations', res.data.negotiation.quotationId]);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.actionBusy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected close(): void {
    confirmDialog(this.dialog, { title: 'Close negotiation', message: 'This negotiation did not conclude in acceptance. Close it?', confirmLabel: 'Close' }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.actionBusy.set(true);
      this.negotiationService.close(this.negotiationId).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.toast.success('Negotiation closed.');
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.actionBusy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }
}
