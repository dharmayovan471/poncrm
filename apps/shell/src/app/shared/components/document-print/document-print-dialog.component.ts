import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { TemplateDocumentType } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import { extractApiError } from '../../../core/api/api-error.util';

export interface DocumentPrintDialogData {
  documentType: TemplateDocumentType;
  documentId: string;
  documentNumber: string;
  /** Set when the document has already been generated, so a reprint can be offered. */
  stampedVersionId?: string | null;
}

interface SelectableTemplate {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  publishedVersionNumber: number | null;
}

interface GenerateResult {
  html: string;
  versionId: string | null;
  versionNumber: number | null;
  templateName: string | null;
  source: 'STAMPED' | 'NEW' | 'BUILT_IN';
}

const BASE = '/administration/document-templates';

/**
 * Chooses which template a document prints with (spec §19/§22).
 *
 * Generating stamps the chosen version onto the document, so the choice is
 * presented plainly — including what a reprint would use — rather than being
 * made silently on the user's behalf.
 */
@Component({
  selector: 'app-document-print-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule],
  template: `
    <h2 mat-dialog-title>Print {{ data.documentNumber }}</h2>
    <mat-dialog-content>
      @if (loading()) {
        <div class="flex items-center gap-3 py-6">
          <mat-spinner diameter="24" />
          <span class="text-sm">Loading templates...</span>
        </div>
      } @else {
        @if (data.stampedVersionId) {
          <div class="mb-4 rounded-theme border-l-4 border-blue-500 bg-blue-50 p-3 text-sm text-blue-800 dark:bg-blue-900/20 dark:text-blue-200">
            This document has been generated before. Reprinting without choosing a template reproduces it exactly as it was sent.
          </div>
        }

        <div class="flex flex-col gap-2">
          <label class="flex cursor-pointer items-start gap-3 rounded-theme border border-gray-200 p-3 dark:border-gray-700">
            <input type="radio" name="tpl" value="" [ngModel]="choice()" (ngModelChange)="choice.set($event)" class="mt-1" />
            <span>
              <span class="block text-sm font-medium">
                {{ data.stampedVersionId ? 'Reprint as generated' : 'Default template' }}
              </span>
              <span class="block text-xs text-gray-500 dark:text-gray-400">
                {{
                  data.stampedVersionId
                    ? 'Uses the version this document was generated with.'
                    : 'Uses whichever template is set as default for this document type.'
                }}
              </span>
            </span>
          </label>

          @for (t of templates(); track t.id) {
            <label class="flex cursor-pointer items-start gap-3 rounded-theme border border-gray-200 p-3 dark:border-gray-700">
              <input type="radio" name="tpl" [value]="t.id" [ngModel]="choice()" (ngModelChange)="choice.set($event)" class="mt-1" />
              <span class="min-w-0">
                <span class="block text-sm font-medium">
                  {{ t.name }}
                  @if (t.isDefault) {
                    <span class="ml-1 rounded bg-green-100 px-1.5 py-0.5 text-[11px] font-medium text-green-700 dark:bg-green-900/40 dark:text-green-300">Default</span>
                  }
                  @if (t.publishedVersionNumber) {
                    <span class="ml-1 font-mono text-[11px] text-gray-400">v{{ t.publishedVersionNumber }}</span>
                  }
                </span>
                @if (t.description) {
                  <span class="block text-xs text-gray-500 dark:text-gray-400">{{ t.description }}</span>
                }
              </span>
            </label>
          }

          @if (templates().length === 0) {
            <p class="rounded-theme bg-gray-50 p-3 text-sm text-gray-500 dark:bg-gray-800/60 dark:text-gray-400">
              No published templates for this document type yet — the built-in layout will be used.
              Templates are configured under Settings &rarr; Template Configuration.
            </p>
          }
        </div>

        @if (choice() && data.stampedVersionId) {
          <label class="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" [ngModel]="regenerate()" (ngModelChange)="regenerate.set($event)" />
            Re-stamp this document with the chosen template
          </label>
          <p class="form-hint">Without this, the document keeps reprinting from the version it was generated with.</p>
        }

        @if (errorMessage()) {
          <div class="mt-3 rounded-theme border-l-4 border-red-500 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">
            {{ errorMessage() }}
          </div>
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button type="button" class="btn-secondary" (click)="dialogRef.close()">Cancel</button>
      <button type="button" class="btn-primary" [disabled]="loading() || generating()" (click)="generate()">
        @if (generating()) { <mat-spinner diameter="16" /> } @else { <mat-icon>print</mat-icon> }
        Print
      </button>
    </mat-dialog-actions>
  `,
})
export class DocumentPrintDialogComponent {
  protected readonly dialogRef = inject(MatDialogRef<DocumentPrintDialogComponent>);
  protected readonly data = inject<DocumentPrintDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(ApiService);

  protected readonly templates = signal<SelectableTemplate[]>([]);
  protected readonly choice = signal<string>('');
  protected readonly regenerate = signal(false);
  protected readonly loading = signal(true);
  protected readonly generating = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly hasChoice = computed(() => this.choice() !== '');

  constructor() {
    this.api.get<SelectableTemplate[]>(`${BASE}/selectable`, { documentType: this.data.documentType }).subscribe({
      next: (res) => {
        if (res.success) this.templates.set(res.data);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  protected generate(): void {
    this.generating.set(true);
    this.errorMessage.set(null);
    this.api
      .post<GenerateResult>(`${BASE}/generate`, {
        documentType: this.data.documentType,
        documentId: this.data.documentId,
        ...(this.choice() ? { templateId: this.choice() } : {}),
        ...(this.regenerate() ? { regenerate: true } : {}),
      })
      .subscribe({
        next: (res) => {
          this.generating.set(false);
          if (!res.success) {
            this.errorMessage.set(res.error.message);
            return;
          }
          this.openPrintWindow(res.data.html);
          this.dialogRef.close(res.data);
        },
        error: (err: unknown) => {
          this.generating.set(false);
          this.errorMessage.set(extractApiError(err).message);
        },
      });
  }

  /**
   * Opens the rendered document in its own window and calls print.
   *
   * A separate window rather than the current page: the fragment carries its own
   * `@page` rules and must not inherit the application's stylesheet.
   */
  private openPrintWindow(html: string): void {
    const win = window.open('', '_blank');
    if (!win) {
      this.errorMessage.set('Your browser blocked the print window. Allow pop-ups for this site and try again.');
      return;
    }
    win.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>${this.data.documentNumber}</title></head>` +
        `<body style="margin:0">${html}</body></html>`,
    );
    win.document.close();
    // Give the browser a tick to lay the document out before the print dialog.
    win.addEventListener('load', () => win.print());
    setTimeout(() => {
      if (win.document.readyState === 'complete') win.print();
    }, 400);
  }
}
