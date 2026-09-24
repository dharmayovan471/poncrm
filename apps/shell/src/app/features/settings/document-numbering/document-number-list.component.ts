import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { DOCUMENT_TYPE_MODULES, NUMBER_CONFIG_MODULES, PERMISSIONS, type NumberConfigModule } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { DocumentNumberConfig } from '../models/document-number-config.models';
import { DocumentNumberConfigService } from '../services/document-number-config.service';

type LoadState = 'loading' | 'ready' | 'error';

/** One doc-type's worth of extra label, for the module-grouped display. */
const MODULE_LABELS: Record<NumberConfigModule, string> = {
  CRM: 'CRM',
  SALES: 'Sales',
  PURCHASE: 'Purchase',
  INVENTORY: 'Inventory',
  HRMS: 'HRMS',
  MARKETING: 'Marketing',
};

interface ModuleGroup {
  module: NumberConfigModule;
  label: string;
  rows: DocumentNumberConfig[];
}

/**
 * Item 23's table, grouped by module (CRM / Sales / Purchase / Inventory /
 * HRMS / Marketing) — mirroring the backend's own scoping, so what a user
 * sees here matches exactly what they're allowed to touch. The API already
 * filters the list to modules the caller can view at all; the per-row
 * edit/activate controls are additionally gated per-module here since a
 * VIEW-only module inside an otherwise-editable list must still render
 * read-only.
 */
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

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly rows = signal<DocumentNumberConfig[]>([]);

  /** Rows the API returned, grouped by owning module and ordered the same way `NUMBER_CONFIG_MODULES` lists them. */
  protected readonly groups = computed<ModuleGroup[]>(() => {
    const byModule = new Map<NumberConfigModule, DocumentNumberConfig[]>();
    for (const row of this.rows()) {
      const module = DOCUMENT_TYPE_MODULES[row.docType];
      const list = byModule.get(module);
      if (list) list.push(row);
      else byModule.set(module, [row]);
    }
    return NUMBER_CONFIG_MODULES.filter((module) => byModule.has(module)).map((module) => ({
      module,
      label: MODULE_LABELS[module],
      rows: byModule.get(module)!,
    }));
  });

  /** Whether the current user can edit/activate document types in this module — checked per-group, not by one flat permission, so a module the API returned as view-only renders read-only here too. */
  protected canManage(module: NumberConfigModule): boolean {
    return this.permissions.hasAny([PERMISSIONS.NUMBER_CONFIG_MANAGE, PERMISSIONS[`NUMBER_CONFIG_${module}_MANAGE`]]);
  }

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
