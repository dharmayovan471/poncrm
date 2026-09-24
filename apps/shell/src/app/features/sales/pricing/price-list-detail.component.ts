import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Product } from '../../purchase/models/purchase.models';
import { ProductService } from '../../purchase/services/purchase.service';
import type { PriceListItemRow, PriceListRow } from '../models/sales.models';
import { PriceListService } from '../services/sales.service';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-price-list-detail',
  imports: [ReactiveFormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    BreadcrumbComponent,],
  templateUrl: './price-list-detail.component.html',
})
export class PriceListDetailComponent {
  private readonly fb = inject(FormBuilder);
  private readonly priceListService = inject(PriceListService);
  private readonly productService = inject(ProductService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  protected readonly priceListId = signal<string>('');
  protected readonly state = signal<LoadState>('loading');
  protected readonly list = signal<PriceListRow | null>(null);
  protected readonly items = signal<PriceListItemRow[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly itemsLoading = signal(false);
  protected readonly saving = signal(false);
  protected readonly search = signal('');

  /** The row currently open in the inline editor, or null while adding a new one. */
  protected readonly editingId = signal<string | null>(null);
  protected readonly showAddRow = signal(false);

  protected readonly form = this.fb.group({
    productId: ['', Validators.required],
    unitPrice: [0, [Validators.required, Validators.min(0)]],
    minQuantity: [0, [Validators.required, Validators.min(0)]],
    discountPercent: [0, [Validators.required, Validators.min(0), Validators.max(100)]],
  });

  /**
   * Products not yet priced at the slab being entered. Filtering the picker is
   * what stops the commonest rejection — a duplicate product/slab pair — from
   * being reachable at all when adding a fresh row.
   */
  protected readonly selectableProducts = computed(() => {
    const editing = this.editingId();
    const slab = Number(this.form.get('minQuantity')?.value ?? 0);
    const taken = new Set(
      this.items()
        .filter((i) => i.id !== editing && Number(i.minQuantity) === slab)
        .map((i) => i.productId),
    );
    return this.products().filter((p) => !taken.has(p.id));
  });

  /** The net rate the entered price and discount produce — the figure an order will actually use. */
  protected readonly netPreview = computed(() => {
    const raw = this.form.getRawValue();
    const price = Number(raw.unitPrice ?? 0);
    const discount = Number(raw.discountPercent ?? 0);
    return (Math.round((price - (price * discount) / 100) * 100) / 100).toFixed(2);
  });

  constructor() {
    this.priceListId.set(this.route.snapshot.paramMap.get('id') ?? '');
    this.load();
  }

  protected load(): void {
    this.state.set('loading');

    // 200 is the server's ceiling; asking for more is rejected outright and
    // leaves the product picker empty with nothing on screen to say why.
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

    this.priceListService.get(this.priceListId()).subscribe({
      next: (res) => {
        if (!res.success) {
          this.toast.error(res.error.message);
          this.state.set('error');
          return;
        }
        this.list.set(res.data);
        this.state.set('ready');
        this.loadItems();
      },
      error: (err: unknown) => {
        this.toast.error(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected loadItems(): void {
    this.itemsLoading.set(true);
    this.priceListService.items(this.priceListId(), { search: this.search() || undefined, pageSize: 500 }).subscribe({
      next: (res) => {
        this.itemsLoading.set(false);
        if (res.success) this.items.set(res.data.items);
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => {
        this.itemsLoading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected onSearchInput(value: string): void {
    this.search.set(value);
    this.loadItems();
  }

  protected startAdd(): void {
    this.editingId.set(null);
    this.form.reset({ productId: '', unitPrice: 0, minQuantity: 0, discountPercent: 0 });
    this.showAddRow.set(true);
  }

  protected startEdit(item: PriceListItemRow): void {
    this.showAddRow.set(false);
    this.editingId.set(item.id);
    this.form.reset({
      productId: item.productId,
      unitPrice: Number(item.unitPrice),
      minQuantity: Number(item.minQuantity),
      discountPercent: Number(item.discountPercent),
    });
  }

  protected cancelEdit(): void {
    this.editingId.set(null);
    this.showAddRow.set(false);
    this.form.reset({ productId: '', unitPrice: 0, minQuantity: 0, discountPercent: 0 });
  }

  /** Prefills the rate from the product's standard price, so a list is a deviation from a known figure rather than a blank. */
  protected onProductChosen(productId: string): void {
    const product = this.products().find((p) => p.id === productId);
    if (product && !Number(this.form.get('unitPrice')?.value)) {
      this.form.patchValue({ unitPrice: Number(product.standardSellingPrice) });
    }
  }

  protected saveRow(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.error('Fix the highlighted fields before saving.');
      return;
    }

    const raw = this.form.getRawValue();
    const body = {
      productId: raw.productId!,
      unitPrice: Number(raw.unitPrice),
      minQuantity: Number(raw.minQuantity),
      discountPercent: Number(raw.discountPercent),
    };

    this.saving.set(true);
    const editing = this.editingId();
    const request = editing
      ? this.priceListService.updateItem(this.priceListId(), editing, body)
      : this.priceListService.addItem(this.priceListId(), body);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.toast.success(editing ? 'Price updated' : 'Price added');
        this.cancelEdit();
        this.loadItems();
        this.refreshCounts();
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected deleteRow(item: PriceListItemRow): void {
    confirmDialog(this.dialog, {
      title: `Remove ${item.productName}?`,
      message:
        Number(item.minQuantity) > 0
          ? `Its rate from ${item.minQuantity} units will be removed from this list.`
          : 'Its rate will be removed from this list.',
      confirmLabel: 'Remove',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.priceListService.deleteItem(this.priceListId(), item.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success(res.data.message);
            this.loadItems();
            this.refreshCounts();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  protected editList(): void {
    void this.router.navigate(['/sales/price-lists', this.priceListId(), 'edit']);
  }

  protected back(): void {
    void this.router.navigate(['/sales/price-lists']);
  }

  /** The net rate a stored row resolves to — the same arithmetic the pricing engine applies. */
  private netRateValue(item: PriceListItemRow): number {
    const price = Number(item.unitPrice);
    const discount = Number(item.discountPercent);
    return Math.round((price - (price * discount) / 100) * 100) / 100;
  }

  /** Rates are money, so they carry two decimals even when they are round — matching the list rate beside them. */
  protected netRate(item: PriceListItemRow): string {
    return this.netRateValue(item).toFixed(2);
  }

  /**
   * Quantities are stored at 4dp to allow fractional units, but a slab of "50"
   * should read as 50, not 50.0000. Trailing zeros are dropped and a genuinely
   * fractional slab keeps its digits.
   */
  protected qtyLabel(value: unknown): string {
    return String(Number(value));
  }

  /** How the list rate compares with the product's standard price, as a signed percentage. */
  protected varianceFromStandard(item: PriceListItemRow): number | null {
    const standard = Number(item.standardSellingPrice);
    if (!standard) return null;
    return Math.round(((this.netRateValue(item) - standard) / standard) * 1000) / 10;
  }

  protected validityLabel(list: PriceListRow): string {
    if (!list.validFrom && !list.validTo) return 'Always applies';
    const from = list.validFrom ? new Date(list.validFrom).toLocaleDateString() : 'Any time';
    const to = list.validTo ? new Date(list.validTo).toLocaleDateString() : 'onwards';
    return `${from} — ${to}`;
  }

  /** Keeps the header's product count honest after a row is added or removed. */
  private refreshCounts(): void {
    this.priceListService.get(this.priceListId()).subscribe({
      next: (res) => {
        if (res.success) this.list.set(res.data);
      },
      error: () => {
        // The grid below is already correct; a stale header count is not worth
        // an error toast on top of whatever the user was doing.
      },
    });
  }
}
