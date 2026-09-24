import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Customer } from '../../crm/models/customer.models';
import { CustomerService } from '../../crm/services/customer.service';
import type { Product } from '../../purchase/models/purchase.models';
import { ProductService } from '../../purchase/services/purchase.service';
import type { CustomerSpecialPriceRow } from '../models/sales.models';
import { CustomerPriceService } from '../services/sales.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

@Component({
  selector: 'app-customer-price-list',
  imports: [ReactiveFormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './customer-price-list.component.html',
})
export class CustomerPriceListComponent {
  private readonly fb = inject(FormBuilder);
  private readonly customerPriceService = inject(CustomerPriceService);
  private readonly customerService = inject(CustomerService);
  private readonly productService = inject(ProductService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly rows = signal<CustomerSpecialPriceRow[]>([]);
  protected readonly customers = signal<Customer[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly total = signal(0);

  protected readonly searchTerm = signal('');
  protected readonly customerFilter = signal('');
  protected readonly isActive = signal<'' | 'true' | 'false'>('');

  /** The agreement open in the editor — an id when amending, 'new' when agreeing a fresh one, null when the panel is closed. */
  protected readonly editing = signal<string | 'new' | null>(null);

  protected readonly form = this.fb.group({
    customerId: ['', Validators.required],
    productId: ['', Validators.required],
    unitPrice: [0, [Validators.required, Validators.min(0)]],
    minQuantity: [0, [Validators.required, Validators.min(0)]],
    validFrom: [''],
    validTo: [''],
    reference: [''],
    isActive: [true],
  });

  /** The standard price of whichever product is selected, so the agreed rate can be read against it while typing. */
  protected readonly selectedStandardPrice = computed(() => {
    const productId = this.form.getRawValue().productId;
    const product = this.products().find((p) => p.id === productId);
    return product ? Number(product.standardSellingPrice) : null;
  });

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.load();
    });

    // 200 is the server's ceiling on both of these; asking for more is rejected
    // outright and leaves the picker empty with nothing on screen to say why.
    this.customerService.list({ pageSize: 200 }).subscribe({
      next: (res) => {
        if (res.success) this.customers.set(res.data.items);
        else this.toast.error(`Customers could not be loaded: ${res.error.message}`);
      },
      error: (err: unknown) => {
        this.customers.set([]);
        this.toast.error(`Customers could not be loaded: ${extractApiError(err).message}`);
      },
    });
    this.productService.list({ pageSize: 200, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) this.products.set(res.data.items);
        else this.toast.error(`Products could not be loaded: ${res.error.message}`);
      },
      error: (err: unknown) => {
        this.products.set([]);
        this.toast.error(`Products could not be loaded: ${extractApiError(err).message}`);
      },
    });

    this.load();
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onFilterChange(): void {
    this.load();
  }

  protected startAdd(): void {
    this.form.reset({
      customerId: this.customerFilter() || '',
      productId: '',
      unitPrice: 0,
      minQuantity: 0,
      validFrom: '',
      validTo: '',
      reference: '',
      isActive: true,
    });
    this.form.get('customerId')?.enable();
    this.form.get('productId')?.enable();
    this.editing.set('new');
  }

  protected startEdit(row: CustomerSpecialPriceRow): void {
    this.form.reset({
      customerId: row.customerId,
      productId: row.productId,
      unitPrice: Number(row.unitPrice),
      minQuantity: Number(row.minQuantity),
      validFrom: row.validFrom ?? '',
      validTo: row.validTo ?? '',
      reference: row.reference ?? '',
      isActive: row.isActive,
    });
    // Which customer and which product this agreement is for are fixed —
    // changing either would be a different agreement, so it is a withdraw
    // plus a new one. The server enforces the same rule.
    this.form.get('customerId')?.disable();
    this.form.get('productId')?.disable();
    this.editing.set(row.id);
  }

  protected cancelEdit(): void {
    this.editing.set(null);
    this.form.get('customerId')?.enable();
    this.form.get('productId')?.enable();
  }

  protected onProductChosen(productId: string): void {
    const product = this.products().find((p) => p.id === productId);
    if (product && !Number(this.form.get('unitPrice')?.value)) {
      this.form.patchValue({ unitPrice: Number(product.standardSellingPrice) });
    }
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.error('Fix the highlighted fields before saving.');
      return;
    }

    const raw = this.form.getRawValue();
    if (raw.validFrom && raw.validTo && raw.validFrom > raw.validTo) {
      this.toast.error('Valid-to must be on or after valid-from.');
      return;
    }

    const editing = this.editing();
    this.saving.set(true);

    const request =
      editing === 'new'
        ? this.customerPriceService.create({
            customerId: raw.customerId!,
            productId: raw.productId!,
            unitPrice: Number(raw.unitPrice),
            minQuantity: Number(raw.minQuantity),
            validFrom: raw.validFrom || '',
            validTo: raw.validTo || '',
            reference: raw.reference?.trim() || undefined,
            isActive: !!raw.isActive,
          })
        : this.customerPriceService.update(editing!, {
            unitPrice: Number(raw.unitPrice),
            minQuantity: Number(raw.minQuantity),
            validFrom: raw.validFrom || '',
            validTo: raw.validTo || '',
            reference: raw.reference?.trim() || undefined,
            isActive: !!raw.isActive,
          });

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.toast.success(editing === 'new' ? 'Customer price agreed' : 'Customer price updated');
        this.cancelEdit();
        this.load();
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected withdraw(row: CustomerSpecialPriceRow): void {
    confirmDialog(this.dialog, {
      title: `Withdraw this price?`,
      message: `${row.customerName} will go back to their price list rate for ${row.productName}.`,
      confirmLabel: 'Withdraw',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.customerPriceService.delete(row.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success(res.data.message);
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /** How far the agreed rate sits below (or above) the product's standard price. */
  protected varianceFromStandard(row: CustomerSpecialPriceRow): number | null {
    const standard = Number(row.standardSellingPrice);
    if (!standard) return null;
    return Math.round(((Number(row.unitPrice) - standard) / standard) * 1000) / 10;
  }

  /** Quantities are stored at 4dp for fractional units; a slab of 50 should read as 50, not 50.0000. */
  protected qtyLabel(value: unknown): string {
    return String(Number(value));
  }

  protected validityLabel(row: CustomerSpecialPriceRow): string {
    if (!row.validFrom && !row.validTo) return 'No expiry';
    const from = row.validFrom ? new Date(row.validFrom).toLocaleDateString() : 'Any time';
    const to = row.validTo ? new Date(row.validTo).toLocaleDateString() : 'onwards';
    return `${from} — ${to}`;
  }

  /** True once the window has closed — the row is then shown as spent rather than live. */
  protected isExpired(row: CustomerSpecialPriceRow): boolean {
    if (!row.validTo) return false;
    return row.validTo < new Date().toISOString().slice(0, 10);
  }

  private load(): void {
    this.loading.set(true);
    this.customerPriceService
      .list({
        search: this.searchTerm() || undefined,
        customerId: this.customerFilter() || undefined,
        isActive: this.isActive() === '' ? undefined : this.isActive() === 'true',
        pageSize: 200,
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
