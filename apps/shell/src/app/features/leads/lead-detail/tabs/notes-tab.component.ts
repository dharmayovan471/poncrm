import { DatePipe } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { createLeadNoteSchema } from '@pon/shared';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import type { LeadNote } from '../../models/lead.models';
import { LeadNoteService } from '../../services/lead-note.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

/** Notes tab, shared by Lead Detail and Opportunity Detail — pass exactly one of `leadId` / `opportunityId`. */
@Component({
  selector: 'app-notes-tab',
  imports: [DatePipe, ReactiveFormsModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './notes-tab.component.html',
})
export class NotesTabComponent implements OnChanges {
  @Input() leadId = '';
  @Input() opportunityId = '';

  private readonly noteService = inject(LeadNoteService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly notes = signal<LeadNote[]>([]);

  protected readonly form = this.fb.group({
    note: [''],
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
    const validation = zodValidate(createLeadNoteSchema, { note: (raw.note ?? '').trim() });
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      return;
    }
    applyZodErrors(this.form, undefined);
    this.saving.set(true);

    const create$ = this.leadId
      ? this.noteService.create(this.leadId, validation.data)
      : this.noteService.createForOpportunity(this.opportunityId, validation.data);
    create$.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success('Note added.');
          this.form.reset({ note: '' });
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

  private load(): void {
    this.loading.set(true);
    const list$ = this.leadId ? this.noteService.list(this.leadId) : this.noteService.listForOpportunity(this.opportunityId);
    list$.subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          this.notes.set(res.data);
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
