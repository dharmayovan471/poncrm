import { DatePipe } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { FOLLOWUP_TYPES, PERMISSIONS, completeFollowUpSchema, createLeadFollowUpSchema, editFollowUpSchema, type FollowUpType } from '@pon/shared';

import { extractApiError } from '../../../../core/api/api-error.util';
import { PermissionService } from '../../../../core/auth/permission.service';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import { promptDialog } from '../../../../shared/components/prompt-dialog/prompt-dialog.component';
import { StatusChipComponent } from '../../../../shared/components/status-chip/status-chip.component';
import type { TenantUserListItem } from '../../../settings/models/tenant-user.models';
import { TenantUserService } from '../../../settings/services/tenant-user.service';
import type { LeadFollowUp } from '../../models/lead.models';
import { LeadFollowUpService } from '../../services/lead-follow-up.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

/** Follow-ups tab, shared by Lead Detail and Opportunity Detail — pass exactly one of `leadId` / `opportunityId`. */
@Component({
  selector: 'app-follow-ups-tab',
  imports: [DatePipe, ReactiveFormsModule, MatIconModule, MatProgressSpinnerModule, StatusChipComponent, AutoCapitalizeDirective],
  templateUrl: './follow-ups-tab.component.html',
})
export class FollowUpsTabComponent implements OnChanges {
  @Input() leadId?: string;
  @Input() opportunityId?: string;

  private readonly followUpService = inject(LeadFollowUpService);
  private readonly userService = inject(TenantUserService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly dialog = inject(MatDialog);

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly showForm = signal(false);
  protected readonly followUps = signal<LeadFollowUp[]>([]);
  protected readonly editingId = signal<string | null>(null);
  protected readonly completingId = signal<string | null>(null);
  protected readonly followUpTypes = FOLLOWUP_TYPES;
  protected readonly users = signal<TenantUserListItem[]>([]);
  protected readonly today = new Date().toISOString().slice(0, 10);

  protected readonly form = this.fb.group({
    followUpDate: [''],
    followUpTime: [''],
    followUpType: ['CALL' as FollowUpType],
    remarks: [''],
    assignedTo: [''],
  });

  protected readonly editForm = this.fb.group({
    followUpDate: [''],
    followUpTime: [''],
    followUpType: ['CALL' as FollowUpType],
    remarks: [''],
  });

  protected readonly completeForm = this.fb.group({
    outcome: [''],
    nextAction: [''],
  });

  constructor() {
    if (this.permissions.has(PERMISSIONS.USER_VIEW)) {
      this.userService.list({ pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.users.set(res.data.items); },
        error: () => undefined,
      });
    }
  }

  ngOnChanges(): void {
    if (this.leadId || this.opportunityId) {
      this.load();
    }
  }

  protected typeLabel(type: string): string {
    return type.charAt(0) + type.slice(1).toLowerCase().replace(/_/g, ' ');
  }

  protected userName(id: string | null): string {
    if (!id) return '';
    const user = this.users().find((u) => u.id === id);
    return user ? `${user.firstName} ${user.lastName}` : id;
  }

  protected error(name: string): string | null {
    return fieldError(this.form.get(name));
  }

  protected editError(name: string): string | null {
    return fieldError(this.editForm.get(name));
  }

  protected toggleForm(): void {
    this.showForm.update((value) => !value);
  }

  protected submit(): void {
    const raw = this.form.getRawValue();
    const validation = zodValidate(createLeadFollowUpSchema, {
      leadId: this.leadId || undefined,
      opportunityId: this.opportunityId || undefined,
      followUpDate: raw.followUpDate || '',
      followUpTime: raw.followUpTime || undefined,
      followUpType: raw.followUpType || undefined,
      remarks: raw.remarks?.trim() ? raw.remarks.trim() : undefined,
      assignedTo: raw.assignedTo?.trim() ? raw.assignedTo.trim() : undefined,
    });
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      return;
    }
    applyZodErrors(this.form, undefined);
    this.saving.set(true);

    const create$ = this.leadId
      ? this.followUpService.createForLead(this.leadId, validation.data)
      : this.followUpService.createForOpportunity(this.opportunityId!, validation.data);

    create$.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success('Follow-up scheduled.');
          this.form.reset({ followUpDate: '', followUpTime: '', followUpType: 'CALL', remarks: '', assignedTo: '' });
          this.showForm.set(false);
          this.load();
        } else if (res.error.fieldErrors) {
          applyZodErrors(this.form, res.error.fieldErrors);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const info = extractApiError(err);
        if (info.fieldErrors) {
          applyZodErrors(this.form, info.fieldErrors);
        } else {
          this.toast.error(info.message);
        }
      },
    });
  }

  protected startReschedule(followUp: LeadFollowUp): void {
    this.completingId.set(null);
    this.editingId.set(followUp.id);
    this.editForm.reset({
      followUpDate: followUp.followUpDate?.slice(0, 10) ?? '',
      followUpTime: followUp.followUpTime ?? '',
      followUpType: followUp.followUpType ?? 'CALL',
      remarks: followUp.remarks ?? '',
    });
  }

  protected cancelReschedule(): void {
    this.editingId.set(null);
  }

  protected saveReschedule(): void {
    const id = this.editingId();
    if (!id) return;

    const raw = this.editForm.getRawValue();
    const validation = zodValidate(editFollowUpSchema, {
      followUpDate: raw.followUpDate || '',
      followUpTime: raw.followUpTime || undefined,
      followUpType: raw.followUpType || undefined,
      remarks: raw.remarks?.trim() ? raw.remarks.trim() : undefined,
    });
    if (!validation.success) {
      applyZodErrors(this.editForm, validation.fieldErrors);
      return;
    }
    applyZodErrors(this.editForm, undefined);

    this.followUpService.edit(id, validation.data).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success('Follow-up rescheduled.');
          this.editingId.set(null);
          this.load();
        } else if (res.error.fieldErrors) {
          applyZodErrors(this.editForm, res.error.fieldErrors);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected startComplete(followUp: LeadFollowUp): void {
    this.editingId.set(null);
    this.completingId.set(followUp.id);
    this.completeForm.reset({ outcome: '', nextAction: '' });
  }

  protected cancelComplete(): void {
    this.completingId.set(null);
  }

  protected confirmComplete(): void {
    const id = this.completingId();
    if (!id) return;

    const raw = this.completeForm.getRawValue();
    const validation = zodValidate(completeFollowUpSchema, {
      outcome: raw.outcome?.trim() ? raw.outcome.trim() : undefined,
      nextAction: raw.nextAction?.trim() ? raw.nextAction.trim() : undefined,
    });
    if (!validation.success) {
      applyZodErrors(this.completeForm, validation.fieldErrors);
      return;
    }

    this.followUpService.complete(id, validation.data).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success('Follow-up marked complete.');
          this.completingId.set(null);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected cancel(followUp: LeadFollowUp): void {
    promptDialog(this.dialog, {
      title: 'Cancel follow-up',
      label: 'Reason for cancelling',
      confirmLabel: 'Cancel follow-up',
    }).subscribe((reason) => {
      if (!reason) return;

      this.followUpService.cancel(followUp.id, { cancelledReason: reason }).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Follow-up cancelled.');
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
    const list$ = this.leadId ? this.followUpService.listForLead(this.leadId) : this.followUpService.listForOpportunity(this.opportunityId!);
    list$.subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          this.followUps.set(res.data);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
