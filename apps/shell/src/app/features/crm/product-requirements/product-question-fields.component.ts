import { Component, Input, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

import { ToastService } from '../../../core/notifications/toast.service';
import { FileUploadComponent } from '../../../shared/components/file-upload/file-upload.component';
import type { AttachmentParent } from '../services/attachment.service';
import type { AnswerValue, FileConfig, ProductQuestion } from '../models/product-requirement.models';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

const DEFAULT_FILE_CONFIG: FileConfig = {
  allowMultiple: true,
  maxSizeMb: 10,
  allowedExtensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'dwg'],
};

/**
 * Renders one questionnaire's dynamic controls (all 9 question types) and
 * captures answers into a plain, directly-mutated `answers` object — shared
 * by `ProductsTabComponent` (an already-saved requirement line: FILE_UPLOAD
 * uploads for real via `fileUploadParent`) and the Lead/Opportunity create
 * form's staged product lines (no `productRequirementId` yet, so FILE_UPLOAD
 * buffers picked files locally into `pendingFiles` instead — uploaded for
 * real once the line's requirement is actually created on submit).
 */
@Component({
  selector: 'app-product-question-fields',
  imports: [FormsModule, MatIconModule, FileUploadComponent, AutoCapitalizeDirective],
  templateUrl: './product-question-fields.component.html',
})
export class ProductQuestionFieldsComponent {
  @Input({ required: true }) questions: ProductQuestion[] = [];
  @Input({ required: true }) answers: Record<string, AnswerValue> = {};
  @Input() canManage = true;
  /** Provide when a real productRequirement (and thus answer id) already exists — FILE_UPLOAD questions render the real uploader. */
  @Input() fileUploadParent?: (questionId: string) => AttachmentParent;
  /** Provide instead, while the line is still staged (unsaved) — FILE_UPLOAD questions render a local picker that buffers into this map, keyed by questionId. Directly mutated, same convention as `answers`. */
  @Input() pendingFiles?: Record<string, File[]>;

  private readonly toast = inject(ToastService);

  protected toggleMultiSelect(questionId: string, value: string, checked: boolean): void {
    const current = (this.answers[questionId] as string[] | null) ?? [];
    this.answers[questionId] = checked ? [...current, value] : current.filter((v) => v !== value);
  }

  protected isMultiSelectChecked(questionId: string, value: string): boolean {
    return ((this.answers[questionId] as string[] | null) ?? []).includes(value);
  }

  protected fileConfigFor(q: ProductQuestion): FileConfig {
    return q.fileConfig ?? DEFAULT_FILE_CONFIG;
  }

  protected pendingFilesFor(questionId: string): File[] {
    return this.pendingFiles?.[questionId] ?? [];
  }

  protected onPendingFilesPicked(q: ProductQuestion, input: HTMLInputElement): void {
    const picked = input.files;
    if (!picked || picked.length === 0 || !this.pendingFiles) return;
    const config = this.fileConfigFor(q);
    const current = this.pendingFiles[q.id] ?? [];
    const incoming = config.allowMultiple ? Array.from(picked) : [picked[0]!];
    const accepted: File[] = config.allowMultiple ? [...current] : [];

    for (const file of incoming) {
      const ext = (file.name.split('.').pop() ?? '').toLowerCase();
      if (config.allowedExtensions.length > 0 && !config.allowedExtensions.includes(ext)) {
        this.toast.error(`"${file.name}" is a .${ext} file — allowed types are ${config.allowedExtensions.join(', ')}.`);
        continue;
      }
      if (file.size > config.maxSizeMb * 1024 * 1024) {
        this.toast.error(`"${file.name}" is larger than the ${config.maxSizeMb} MB limit.`);
        continue;
      }
      accepted.push(file);
    }
    this.pendingFiles[q.id] = accepted;
    input.value = '';
  }

  protected removePendingFile(questionId: string, file: File): void {
    if (!this.pendingFiles) return;
    this.pendingFiles[questionId] = (this.pendingFiles[questionId] ?? []).filter((f) => f !== file);
  }

  protected formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
}
