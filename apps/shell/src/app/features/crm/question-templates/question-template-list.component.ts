import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { Router } from '@angular/router';
import { PERMISSIONS, type PermissionCode } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import { DataTableComponent, type DataTableColumn, type DataTablePageEvent } from '../../../shared/components/data-table/data-table.component';
import type { Product } from '../../purchase/models/purchase.models';
import { ProductService } from '../../purchase/services/purchase.service';
import type { ProductQuestionTemplate } from '../models/product-requirement.models';
import { ProductQuestionTemplateService } from '../services/product-question-template.service';

@Component({
  selector: 'app-question-template-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatMenuModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './question-template-list.component.html',
})
export class QuestionTemplateListComponent {
  private readonly templateService = inject(ProductQuestionTemplateService);
  private readonly productService = inject(ProductService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly searchTerm = signal('');
  protected readonly productId = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);

  protected readonly loading = signal(false);
  protected readonly rows = signal<ProductQuestionTemplate[]>([]);
  protected readonly total = signal(0);
  protected readonly products = signal<Product[]>([]);

  protected readonly columns: DataTableColumn[] = [
    { key: 'templateName', label: 'Template' },
    { key: 'appliesTo', label: 'Applies to' },
    { key: 'questionCount', label: 'Questions' },
    { key: 'isActive', label: 'Active' },
    { key: 'actions', label: '' },
  ];

  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    this.productService.list({ pageSize: 200, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.products.set(res.data.items); },
      error: () => undefined,
    });
    this.load();
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  protected appliesTo(row: ProductQuestionTemplate): string {
    return row.productName ? `${row.productName} (${row.productCode})` : (row.productTypeName ?? '—');
  }

  protected onRowClick(row: ProductQuestionTemplate): void {
    void this.router.navigate(['/crm/question-templates', row.id]);
  }

  protected createTemplate(): void {
    void this.router.navigate(['/crm/question-templates', 'new']);
  }

  protected deleteTemplate(template: ProductQuestionTemplate, event: Event): void {
    event.stopPropagation();
    confirmDialog(this.dialog, {
      title: 'Delete question template',
      message: `Delete "${template.templateName}"? Its questions are unaffected and remain on the product/type.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.templateService.delete(template.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Template deleted.');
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
    this.templateService
      .list({
        search: this.searchTerm() || undefined,
        productId: this.productId() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.rows.set(res.data.items);
            this.total.set(res.data.total);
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
