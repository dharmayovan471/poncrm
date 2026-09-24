import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { QUESTION_TYPES, QUESTION_TYPE_LABELS, PERMISSIONS, type PermissionCode, type QuestionType } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import type { ProductQuestion } from '../models/product-requirement.models';
import { ProductQuestionService } from '../services/product-question.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

/**
 * The question list/editor, shared by Purchase's inline "Essential Questions"
 * section (pass `productId` — the backend transparently resolves/creates that
 * product's default template, no template language shown here) and the CRM
 * Question Templates screen (pass `templateId` explicitly, either tier).
 * Pass exactly one.
 */
@Component({
  selector: 'app-question-editor',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './question-editor.component.html',
})
export class QuestionEditorComponent implements OnChanges {
  @Input() productId?: string;
  @Input() templateId?: string;
  @Input() heading = 'Essential Questions';
  @Input() subtitle = 'The requirement questionnaire shown when this product is added to a Lead or Opportunity.';

  private readonly questionService = inject(ProductQuestionService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastService);

  protected readonly questionTypes = QUESTION_TYPES;
  protected readonly typeLabels = QUESTION_TYPE_LABELS;

  protected readonly questions = signal<ProductQuestion[]>([]);
  protected readonly showAddQuestion = signal(false);
  protected readonly savingQuestion = signal(false);
  protected newQuestionCode = '';
  protected newQuestionText = '';
  protected newQuestionType: QuestionType = 'TEXT';
  protected newQuestionOptions = '';
  protected newPlaceholder = '';
  protected newHelpText = '';
  protected newQuestionRequired = false;

  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  ngOnChanges(): void {
    if (this.productId || this.templateId) this.load();
  }

  protected needsOptions(): boolean {
    return this.newQuestionType === 'DROPDOWN' || this.newQuestionType === 'MULTISELECT' || this.newQuestionType === 'RADIO';
  }

  protected typeLabel(type: QuestionType): string {
    return this.typeLabels[type];
  }

  protected toggleAddQuestion(): void {
    this.showAddQuestion.update((v) => !v);
  }

  protected addQuestion(): void {
    if (!this.newQuestionCode.trim() || !this.newQuestionText.trim()) {
      this.toast.error('Give the question a code and the question text.');
      return;
    }
    const options = this.needsOptions()
      ? this.newQuestionOptions.split(',').map((s) => s.trim()).filter(Boolean).map((s) => ({ value: s, label: s }))
      : undefined;
    if (this.needsOptions() && (!options || options.length === 0)) {
      this.toast.error('Enter at least one option, comma-separated.');
      return;
    }

    const body = {
      questionCode: this.newQuestionCode.trim(),
      question: this.newQuestionText.trim(),
      questionType: this.newQuestionType,
      options,
      placeholder: this.newPlaceholder.trim() || undefined,
      helpText: this.newHelpText.trim() || undefined,
      isRequired: this.newQuestionRequired,
      displayOrder: this.questions().length,
      isActive: true,
    };

    this.savingQuestion.set(true);
    const create$ = this.productId ? this.questionService.create(this.productId, body) : this.questionService.createForTemplate(this.templateId!, body);

    create$.subscribe({
      next: (res) => {
        this.savingQuestion.set(false);
        if (res.success) {
          this.toast.success('Question added.');
          this.showAddQuestion.set(false);
          this.newQuestionCode = '';
          this.newQuestionText = '';
          this.newQuestionType = 'TEXT';
          this.newQuestionOptions = '';
          this.newPlaceholder = '';
          this.newHelpText = '';
          this.newQuestionRequired = false;
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.savingQuestion.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected toggleQuestionActive(q: ProductQuestion): void {
    const update$ = this.productId
      ? this.questionService.update(this.productId, q.id, { isActive: !q.isActive })
      : this.questionService.updateForTemplate(this.templateId!, q.id, { isActive: !q.isActive });
    update$.subscribe({
      next: (res) => {
        if (res.success) this.load();
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeQuestion(q: ProductQuestion): void {
    const delete$ = this.productId ? this.questionService.delete(this.productId, q.id) : this.questionService.deleteForTemplate(this.templateId!, q.id);
    delete$.subscribe({
      next: (res) => {
        if (res.success) { this.toast.success('Question removed.'); this.load(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  private load(): void {
    const list$ = this.productId ? this.questionService.list(this.productId) : this.questionService.listByTemplate(this.templateId!);
    list$.subscribe({
      next: (res) => { if (res.success) this.questions.set(res.data); },
      error: () => undefined,
    });
  }

  protected readonly PRODUCT_QUESTION_MANAGE = PERMISSIONS.PRODUCT_QUESTION_MANAGE;
}
