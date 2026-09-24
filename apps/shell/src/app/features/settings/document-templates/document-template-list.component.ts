import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import {
  PERMISSIONS,
  TEMPLATE_DOCUMENT_TYPES,
  TEMPLATE_DOCUMENT_TYPE_LABELS,
  type TemplateDocumentType,
} from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { HasPermissionDirective } from '../../../core/auth/has-permission.directive';
import type { DocumentTemplateListItem } from '../models/document-template.models';
import { DocumentTemplateService } from '../services/document-template.service';
import { NewTemplateDialogComponent, type NewTemplateDialogResult } from './new-template-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Template Configuration (spec §13) — the list of printed layouts a tenant
 * owns, grouped by the document each one prints.
 */
@Component({
  selector: 'app-document-template-list',
  imports: [
    DatePipe, FormsModule, RouterLink, MatIconModule, MatMenuModule, MatProgressSpinnerModule,
    BreadcrumbComponent, HasPermissionDirective,
  ],
  templateUrl: './document-template-list.component.html',
})
export class DocumentTemplateListComponent {
  private readonly service = inject(DocumentTemplateService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  protected readonly PERMISSIONS = PERMISSIONS;
  protected readonly documentTypes = TEMPLATE_DOCUMENT_TYPES;
  protected readonly typeLabels = TEMPLATE_DOCUMENT_TYPE_LABELS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly templates = signal<DocumentTemplateListItem[]>([]);
  protected readonly search = signal('');
  protected readonly typeFilter = signal<TemplateDocumentType | ''>('');
  protected readonly busyId = signal<string | null>(null);

  /** Grouped by document type so an administrator sees each document's options together. */
  protected readonly grouped = computed(() => {
    const term = this.search().trim().toLowerCase();
    const type = this.typeFilter();
    const rows = this.templates().filter(
      (t) => (!type || t.documentType === type) && (!term || t.name.toLowerCase().includes(term)),
    );
    return this.documentTypes
      .map((dt) => ({ documentType: dt, label: this.typeLabels[dt], items: rows.filter((r) => r.documentType === dt) }))
      .filter((g) => g.items.length > 0 || !type);
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.list({ pageSize: 200 }).subscribe({
      next: (res) => {
        if (res.success) {
          this.templates.set(res.data.items);
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected createTemplate(): void {
    this.dialog
      .open(NewTemplateDialogComponent, { width: '520px', data: { existing: this.templates() } })
      .afterClosed()
      .subscribe((result: NewTemplateDialogResult | undefined) => {
        if (!result) return;
        this.service.create(result).subscribe({
          next: (res) => {
            if (!res.success) {
              this.toast.error(res.error.message);
              return;
            }
            this.toast.success(`"${res.data.name}" created — design it now`);
            void this.router.navigate(['/settings/document-templates', res.data.id]);
          },
          error: (err: unknown) => this.toast.error(extractApiError(err).message),
        });
      });
  }

  protected setDefault(template: DocumentTemplateListItem): void {
    this.busyId.set(template.id);
    this.service.setDefault(template.id).subscribe({
      next: (res) => {
        this.busyId.set(null);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.toast.success(`"${template.name}" is now the default ${this.typeLabels[template.documentType]} template`);
        this.load();
      },
      error: (err: unknown) => {
        this.busyId.set(null);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected remove(template: DocumentTemplateListItem): void {
    confirmDialog(this.dialog, {
      title: `Delete ${template.name}?`,
      message: 'Documents already printed with this template keep their own version and are unaffected.',
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busyId.set(template.id);
      this.service.delete(template.id).subscribe({
        next: (res) => {
          this.busyId.set(null);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success('Template deleted');
          this.load();
        },
        error: (err: unknown) => {
          this.busyId.set(null);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected statusClass(status: string): string {
    switch (status) {
      case 'PUBLISHED': return 'app-chip-green';
      case 'ARCHIVED': return 'app-chip-grey';
      default: return 'app-chip-amber';
    }
  }
}
