import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { DeliveryPlanBoard, DeliveryPlanBoardRow } from '../models/sales.models';
import { SaleOrderService } from '../services/sales.service';

type Bucket = 'all' | 'overdue' | 'today' | 'week' | 'later';

/** What to dispatch, when and where: every open order lot by due date, with stock in hand. */
@Component({
  selector: 'app-delivery-plan-board',
  imports: [DatePipe, DecimalPipe, FormsModule, MatIconModule, MatProgressSpinnerModule, RouterLink, BreadcrumbComponent],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Sales' }, { label: 'Delivery Plan' }]" />
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-page-title">Delivery Plan</h1>
          <p class="text-sm text-gray-500 dark:text-gray-400">Everything still to dispatch on confirmed orders, by due date. Plan lots on each Sales Order.</p>
        </div>
        <button type="button" class="btn-secondary btn-sm print:hidden" (click)="print()"><mat-icon>print</mat-icon> Print</button>
      </div>

      @if (board(); as b) {
        <div class="grid grid-cols-2 gap-3 md:grid-cols-5 print:hidden">
          @for (c of cards(); track c.key) {
            <button type="button" class="theme-card bg-white p-4 text-left dark:bg-gray-900" [style.box-shadow]="bucket() === c.key ? '0 0 0 2px var(--app-accent)' : null" (click)="bucket.set(c.key)">
              <p class="text-xs text-gray-500">{{ c.label }}</p>
              <p class="text-2xl font-semibold tabular-nums" [class]="c.tone">{{ c.count }}</p>
            </button>
          }
        </div>
      }

      <div class="theme-card flex flex-wrap items-end gap-3 bg-white p-3 print:hidden dark:bg-gray-900">
        <div class="min-w-56 flex-1"><label class="form-label" for="dpSearch">Search</label><input id="dpSearch" class="form-input form-input-sm" placeholder="Order, customer or item" [ngModel]="search()" (ngModelChange)="search.set($event)" /></div>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" [ngModel]="shortOnly()" (ngModelChange)="shortOnly.set($event)" /> Only short of stock</label>
        <button type="button" class="btn-secondary btn-sm" (click)="load()"><mat-icon>refresh</mat-icon> Refresh</button>
      </div>

      @if (loading()) {
        <div class="flex items-center justify-center gap-3 py-16"><mat-spinner diameter="32" /><span>Loading...</span></div>
      } @else if (error()) {
        <div class="theme-card border-l-4 border-red-500 bg-white p-4 text-red-600 dark:bg-gray-900">{{ error() }}</div>
      } @else {
        <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                <tr>
                  <th class="px-3 py-2 font-medium">Due</th><th class="px-3 py-2 font-medium">Order / Customer</th><th class="px-3 py-2 font-medium">Item</th>
                  <th class="px-3 py-2 text-right font-medium">To deliver</th><th class="px-3 py-2 text-right font-medium">In stock</th><th class="px-3 py-2 font-medium">Deliver to</th><th class="px-3 py-2 print:hidden"></th>
                </tr>
              </thead>
              <tbody>
                @for (r of visible(); track (r.scheduleId ?? r.saleOrderItemId) + r.dueDate) {
                  <tr class="border-t border-gray-100 align-top dark:border-gray-800">
                    <td class="px-3 py-2 whitespace-nowrap">
                      <span [class.font-semibold]="r.dueDate <= today()" [class.text-red-600]="r.dueDate < today()">{{ r.dueDate | date: 'dd MMM' }}</span>
                      <span class="block text-xs" [class.text-red-600]="r.dueDate < today()" [class.text-gray-500]="r.dueDate >= today()">{{ dueText(r.dueDate) }}</span>
                    </td>
                    <td class="px-3 py-2">
                      <a [routerLink]="['/sales/orders', r.saleOrderId]" class="font-medium hover:underline">{{ r.orderNumber }}</a>
                      <span class="block text-xs text-gray-500">{{ r.customerName }}</span>
                    </td>
                    <td class="px-3 py-2">{{ r.productName }}
                      @if (!r.planned) { <span class="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">not planned</span> }
                      <span class="block text-xs text-gray-500">{{ r.warehouseName }}</span>
                    </td>
                    <td class="px-3 py-2 text-right font-medium tabular-nums whitespace-nowrap">{{ r.pendingQuantity | number: '1.0-4' }} {{ r.uom }}</td>
                    <td class="px-3 py-2 text-right tabular-nums whitespace-nowrap" [class.text-red-600]="r.inStock < r.pendingQuantity" [class.text-green-700]="r.inStock >= r.pendingQuantity">
                      {{ r.inStock | number: '1.0-4' }} {{ r.inStock >= r.pendingQuantity ? '✓' : '✗' }}
                    </td>
                    <td class="max-w-64 px-3 py-2 text-xs text-gray-600 dark:text-gray-400">{{ r.address || '—' }}</td>
                    <td class="px-3 py-2 text-right print:hidden">
                      @if (canDeliver) {
                        <button type="button" class="btn-primary btn-sm" (click)="deliver(r)"><mat-icon>local_shipping</mat-icon> Deliver</button>
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="px-3 py-12 text-center text-gray-500">Nothing to deliver here. 🎉</td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }
    </div>
  `,
})
export class DeliveryPlanBoardComponent {
  private readonly orders = inject(SaleOrderService);
  private readonly router = inject(Router);
  protected readonly canDeliver = inject(PermissionService).has(PERMISSIONS.DELIVERY_CREATE);

  protected readonly board = signal<DeliveryPlanBoard | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly bucket = signal<Bucket>('all');
  protected readonly search = signal('');
  protected readonly shortOnly = signal(false);
  protected readonly today = computed(() => this.board()?.today ?? new Date().toLocaleDateString('en-CA'));
  private readonly weekEnd = computed(() => {
    const d = new Date(`${this.today()}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString().slice(0, 10);
  });

  protected readonly cards = computed(() => {
    const s = this.board()?.summary;
    return [
      { key: 'all' as Bucket, label: 'All to deliver', count: this.board()?.rows.length ?? 0, tone: '' },
      { key: 'overdue' as Bucket, label: 'Overdue', count: s?.overdue ?? 0, tone: 'text-red-600' },
      { key: 'today' as Bucket, label: 'Due today', count: s?.today ?? 0, tone: 'text-amber-600' },
      { key: 'week' as Bucket, label: 'Next 7 days', count: s?.thisWeek ?? 0, tone: '' },
      { key: 'later' as Bucket, label: 'Later', count: s?.later ?? 0, tone: 'text-gray-500' },
    ];
  });

  protected readonly visible = computed(() => {
    const rows = this.board()?.rows ?? [];
    const t = this.today();
    const w = this.weekEnd();
    const term = this.search().trim().toLowerCase();
    return rows.filter((r) => {
      const b = this.bucket();
      if (b === 'overdue' && !(r.dueDate < t)) return false;
      if (b === 'today' && r.dueDate !== t) return false;
      if (b === 'week' && !(r.dueDate > t && r.dueDate <= w)) return false;
      if (b === 'later' && !(r.dueDate > w)) return false;
      if (this.shortOnly() && r.inStock >= r.pendingQuantity) return false;
      return !term || [r.orderNumber, r.customerName, r.productName, r.sku].some((v) => (v ?? '').toLowerCase().includes(term));
    });
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.orders.deliveryPlanBoard({}).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.board.set(res.data);
        else this.error.set(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractApiError(err).message);
      },
    });
  }

  protected dueText(date: string): string {
    const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${this.today()}T00:00:00Z`)) / 86_400_000);
    if (days === 0) return 'today';
    if (days === 1) return 'tomorrow';
    return days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : `in ${days} days`;
  }

  protected deliver(r: DeliveryPlanBoardRow): void {
    void this.router.navigate(['/sales/deliveries', 'new'], {
      queryParams: { saleOrderId: r.saleOrderId, itemId: r.saleOrderItemId, qty: r.pendingQuantity, address: r.planned ? r.address : null },
    });
  }

  protected print(): void {
    window.print();
  }
}
