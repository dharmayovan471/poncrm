import { DatePipe } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { createLeadDocumentSchema } from '@pon/shared';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import { confirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { LeadDocument } from '../../models/lead.models';
import { LeadDocumentService } from '../../services/lead-document.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

/** Documents tab: metadata-only file list (fileName + fileUrl, no upload) + delete. */
@Component({
  selector: 'app-documents-tab',
  imports: [DatePipe, ReactiveFormsModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './documents-tab.component.html',
})
export class DocumentsTabComponent implements OnChanges {
  @Input() leadId = '';
  /** Pass exactly one of `leadId` / `opportunityId` — this tab serves both. */
  @Input() opportunityId = '';

  private readonly documentService = inject(LeadDocumentService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly dialog = inject(MatDialog);

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly documents = signal<LeadDocument[]>([]);

  protected readonly form = this.fb.group({
    fileName: [''],
    fileUrl: [''],
  });

  ngOnChanges(): void {
    if (this.leadId || this.opportunityId) {
      this.load();
    }
  }

  protected error(name: string): string | null {
    return fieldError(this.form.get(name));
  }

  protected submit(): void {
    const raw = this.form.getRawValue();
    const validation = zodValidate(createLeadDocumentSchema, {
      fileName: (raw.fileName ?? '').trim(),
      fileUrl: (raw.fileUrl ?? '').trim(),
    });
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      return;
    }
    applyZodErrors(this.form, undefined);
    this.saving.set(true);

    const create$ = this.leadId
      ? this.documentService.create(this.leadId, validation.data)
      : this.documentService.createForOpportunity(this.opportunityId, validation.data);
    create$.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success('Document added.');
          this.form.reset({ fileName: '', fileUrl: '' });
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

  protected remove(doc: LeadDocument): void {
    confirmDialog(this.dialog, {
      title: 'Remove document',
      message: `Remove "${doc.fileName}" from this lead?`,
      confirmLabel: 'Remove',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;

      const delete$ = this.leadId
        ? this.documentService.delete(this.leadId, doc.id)
        : this.documentService.deleteForOpportunity(this.opportunityId, doc.id);
      delete$.subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Document removed.');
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
    const list$ = this.leadId ? this.documentService.list(this.leadId) : this.documentService.listForOpportunity(this.opportunityId);
    list$.subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          this.documents.set(res.data);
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
