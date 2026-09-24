import { Component, computed, inject, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TEMPLATE_DOCUMENT_TYPES, TEMPLATE_DOCUMENT_TYPE_LABELS, type TemplateDocumentType } from '@pon/shared';

import type { DocumentTemplateListItem } from '../models/document-template.models';

export interface NewTemplateDialogResult {
  name: string;
  documentType: TemplateDocumentType;
  description?: string | null;
  copyFromTemplateId?: string;
}

/** Collects just enough to create a template; the design happens in the designer. */
@Component({
  selector: 'app-new-template-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>New template</h2>
    <mat-dialog-content>
      <div class="flex flex-col gap-4 pt-1">
        <div>
          <label class="form-label" for="tplType">Document type</label>
          <select id="tplType" class="form-select" [(ngModel)]="documentType">
            @for (t of documentTypes; track t) {
              <option [value]="t">{{ typeLabels[t] }}</option>
            }
          </select>
          <p class="form-hint">Which document this layout prints. It cannot be changed later.</p>
        </div>

        <div>
          <label class="form-label" for="tplName">Template name</label>
          <input id="tplName" class="form-input" [(ngModel)]="name" placeholder="e.g. Government Quotation" maxlength="150" />
          @if (nameTaken()) {
            <p class="form-error">A {{ typeLabels[documentType()] }} template with this name already exists.</p>
          }
        </div>

        <div>
          <label class="form-label" for="tplDesc">Description <span class="text-gray-400">(optional)</span></label>
          <input id="tplDesc" class="form-input" [(ngModel)]="description" placeholder="When should this one be used?" maxlength="500" />
        </div>

        <div>
          <label class="form-label" for="tplCopy">Start from</label>
          <select id="tplCopy" class="form-select" [(ngModel)]="copyFrom">
            <option value="">Standard layout for this document type</option>
            @for (t of copyCandidates(); track t.id) {
              <option [value]="t.id">Copy of "{{ t.name }}"</option>
            }
          </select>
          <p class="form-hint">A new template starts from a working layout, not a blank page.</p>
        </div>
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button type="button" class="btn-secondary" (click)="dialogRef.close()">Cancel</button>
      <button type="button" class="btn-primary" [disabled]="!canSubmit()" (click)="submit()">
        <mat-icon>add</mat-icon>
        Create &amp; design
      </button>
    </mat-dialog-actions>
  `,
})
export class NewTemplateDialogComponent {
  protected readonly dialogRef = inject(MatDialogRef<NewTemplateDialogComponent>);
  private readonly data = inject<{ existing: DocumentTemplateListItem[] }>(MAT_DIALOG_DATA);

  protected readonly documentTypes = TEMPLATE_DOCUMENT_TYPES;
  protected readonly typeLabels = TEMPLATE_DOCUMENT_TYPE_LABELS;

  /** Bound with [(ngModel)] via the model() signals, so the computeds below stay live. */
  protected readonly name = model('');
  protected readonly description = model('');
  protected readonly documentType = model<TemplateDocumentType>('QUOTATION');
  protected readonly copyFrom = model('');

  /** Only templates of the same document type can be copied — sections differ per type. */
  protected readonly copyCandidates = computed(() =>
    this.data.existing.filter((t) => t.documentType === this.documentType()),
  );

  /** The server enforces this too; checking here turns a 409 into a hint before the click. */
  protected readonly nameTaken = computed(() => {
    const n = this.name().trim().toLowerCase();
    if (!n) return false;
    return this.data.existing.some((t) => t.documentType === this.documentType() && t.name.trim().toLowerCase() === n);
  });

  protected readonly canSubmit = computed(() => this.name().trim().length > 0 && !this.nameTaken());

  protected submit(): void {
    this.dialogRef.close({
      name: this.name().trim(),
      documentType: this.documentType(),
      description: this.description().trim() || null,
      ...(this.copyFrom() ? { copyFromTemplateId: this.copyFrom() } : {}),
    } satisfies NewTemplateDialogResult);
  }
}
