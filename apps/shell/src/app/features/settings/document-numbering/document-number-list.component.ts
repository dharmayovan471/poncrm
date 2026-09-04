import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { PERMISSIONS, type PermissionCode } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { DocumentNumberConfig } from '../models/document-number-config.models';
import { DocumentNumberConfigService } from '../services/document-number-config.service';

type LoadState = 'loading' | 'ready' | 'error';

/** Item 23's table: one row per known document type, real config or a virtual "unconfigured" default. */
@Component({
  selector: 'app-document-number-list',
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './document-number-list.component.html',
})
export class DocumentNumberListComponent {
  private readonly configService = inject(DocumentNumberConfigService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);

  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly rows = signal<DocumentNumberConfig[]>([]);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.configService.list().subscribe({
      next: (res) => {
        if (res.success) {
          this.rows.set(res.data);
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

  protected label(row: DocumentNumberConfig): string {
    return row.docType
      .split('_')
      .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
      .join(' ');
  }

  protected preview(row: DocumentNumberConfig): string {
    const parts: string[] = [];
    for (const c of row.patternComponents) {
      if (c === 'PREFIX') parts.push(row.prefix);
      else if (c === 'CUSTOMER_CODE' && row.includeCustomerCode) parts.push('CUSTCODE');
      else if (c === 'DIVISION_CODE' && row.includeDivisionCode) parts.push('DIVCODE');
      else if (c === 'FINANCIAL_YEAR' && row.includeFinancialYear) parts.push('25-26');
      else if (c === 'RUNNING_NUMBER') parts.push(String(row.startingNumber).padStart(row.numberPadding, '0'));
    }
    return parts.join(row.separator);
  }

  protected edit(row: DocumentNumberConfig): void {
    void this.router.navigate(['/settings/document-numbering', row.docType]);
  }

  protected toggleActive(row: DocumentNumberConfig): void {
    if (!row.isConfigured) {
      this.toast.error('Configure this document type first before activating it.');
      this.edit(row);
      return;
    }
    this.configService
      .upsert(row.docType, {
        prefix: row.prefix,
        includeCustomerCode: row.includeCustomerCode,
        includeDivisionCode: row.includeDivisionCode,
        includeFinancialYear: row.includeFinancialYear,
        separator: row.separator as never,
        startingNumber: row.startingNumber,
        numberPadding: row.numberPadding,
        resetType: row.resetType,
        patternComponents: row.patternComponents,
        isActive: !row.isActive,
      })
      .subscribe({
        next: (res) => (res.success ? this.load() : this.toast.error(res.error.message)),
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
  }
}
