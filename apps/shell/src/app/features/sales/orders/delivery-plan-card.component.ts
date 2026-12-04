import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, Input, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import type { DeliveryPlan, DeliveryPlanLot } from '../models/sales.models';
import { SaleOrderService } from '../services/sales.service';

interface EditRow {
  saleOrderItemId: string;
  scheduleDate: string;
  quantity: number;
  deliveryAddress: string;
  remarks: string;
}

const todayIso = () => new Date().toLocaleDateString('en-CA');

/**
 * Delivery plan of one sale order: deliver an order line in several lots,
 * each with its own date, quantity and address. Shown on the order page.
 */
@Component({
  selector: 'app-delivery-plan-card',
  imports: [DatePipe, DecimalPipe, FormsModule, MatIconModule],
  template: `
    <div class="theme-card bg-white p-5 dark:bg-gray-900">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2 dark:border-gray-800">
        <div>
          <h2 class="text-section-heading">Delivery Plan</h2>
          <p class="text-xs text-gray-500">Split each item into delivery lots: date, quantity and address.</p>
        </div>
        @if (plan() && !editing() && canEdit && editableStatus()) {
          <button type="button" class="btn-secondary btn-sm" (click)="startEdit()"><mat-icon>edit_calendar</mat-icon> {{ plan()!.lots.length ? 'Edit plan' : 'Plan deliveries' }}</button>
        }
      </div>

      @if (!plan()) {
        <p class="text-sm text-gray-500">Loading...</p>
      } @else if (editing()) {
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="text-left text-xs uppercase tracking-wide text-gray-500">
              <tr><th class="py-1 pr-2 font-medium">Item</th><th class="w-40 py-1 pr-2 font-medium">Date</th><th class="w-32 py-1 pr-2 font-medium">Quantity</th><th class="py-1 pr-2 font-medium">Delivery address</th><th class="w-8"></th></tr>
            </thead>
            <tbody>
              @for (r of rows(); track $index; let i = $index) {
                <tr class="border-t border-gray-100 align-top dark:border-gray-800">
                  <td class="py-2 pr-2">
                    <select class="form-input form-input-sm" [(ngModel)]="r.saleOrderItemId" (ngModelChange)="touch()" [attr.aria-label]="'Item for lot ' + (i + 1)">
                      @for (it of plan()!.items; track it.id) { <option [value]="it.id">{{ it.lineNumber }}. {{ it.productName }}</option> }
                    </select>
                  </td>
                  <td class="py-2 pr-2"><input type="date" class="form-input form-input-sm" [(ngModel)]="r.scheduleDate" [attr.aria-label]="'Date for lot ' + (i + 1)" /></td>
                  <td class="py-2 pr-2"><input type="number" min="0" step="any" class="form-input form-input-sm text-right" [(ngModel)]="r.quantity" (ngModelChange)="touch()" [attr.aria-label]="'Quantity for lot ' + (i + 1)" /></td>
                  <td class="py-2 pr-2"><textarea rows="1" class="form-input form-input-sm" [(ngModel)]="r.deliveryAddress" placeholder="Same as order" [attr.aria-label]="'Address for lot ' + (i + 1)"></textarea></td>
                  <td class="py-2"><button type="button" class="text-gray-400 hover:text-red-600" (click)="removeRow(i)" aria-label="Remove lot"><mat-icon>close</mat-icon></button></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <button type="button" class="btn-secondary btn-sm mt-2" (click)="addRow()"><mat-icon>add</mat-icon> Add lot</button>

        <div class="mt-3 rounded-lg bg-gray-50 p-3 text-xs dark:bg-gray-800">
          @for (it of plan()!.items; track it.id) {
            <div class="flex flex-wrap justify-between gap-2 py-0.5">
              <span>{{ it.lineNumber }}. {{ it.productName }}</span>
              <span class="tabular-nums" [class.text-red-600]="plannedFor(it.id) > +it.quantity">
                Ordered {{ +it.quantity | number: '1.0-4' }} · Planned {{ plannedFor(it.id) | number: '1.0-4' }} · Left {{ +it.quantity - plannedFor(it.id) | number: '1.0-4' }} {{ it.uom }}
              </span>
            </div>
          }
        </div>
        <div class="mt-3 flex gap-2">
          <button type="button" class="btn-primary btn-sm" [disabled]="saving()" (click)="save()">Save plan</button>
          <button type="button" class="btn-secondary btn-sm" (click)="editing.set(false)">Cancel</button>
        </div>
      } @else if (plan()!.lots.length === 0) {
        <p class="text-sm text-gray-500">No delivery plan yet. The whole order is due on {{ plan()!.order.expectedDeliveryDate ? (plan()!.order.expectedDeliveryDate | date: 'dd MMM yyyy') : 'the order date' }}.</p>
      } @else {
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="text-left text-xs uppercase tracking-wide text-gray-500">
              <tr><th class="py-1 pr-2 font-medium">Date</th><th class="py-1 pr-2 font-medium">Item</th><th class="py-1 pr-2 text-right font-medium">Quantity</th><th class="py-1 pr-2 text-right font-medium">Delivered</th><th class="py-1 pr-2 font-medium">Deliver to</th><th class="py-1"></th></tr>
            </thead>
            <tbody>
              @for (l of plan()!.lots; track l.id) {
                <tr class="border-t border-gray-100 dark:border-gray-800">
                  <td class="py-1.5 pr-2 whitespace-nowrap" [class.text-red-600]="l.status !== 'DELIVERED' && l.scheduleDate < today">{{ l.scheduleDate | date: 'dd MMM yyyy' }}</td>
                  <td class="py-1.5 pr-2">{{ itemName(l.saleOrderItemId) }}</td>
                  <td class="py-1.5 pr-2 text-right tabular-nums">{{ l.quantity | number: '1.0-4' }}</td>
                  <td class="py-1.5 pr-2 text-right tabular-nums">
                    @switch (l.status) {
                      @case ('DELIVERED') { <span class="text-green-700">✓ Done</span> }
                      @case ('PARTIAL') { {{ l.deliveredQuantity | number: '1.0-4' }} }
                      @default { — }
                    }
                  </td>
                  <td class="py-1.5 pr-2 text-xs text-gray-600 dark:text-gray-400">{{ l.deliveryAddress || 'Order address' }}</td>
                  <td class="py-1.5 text-right">
                    @if (l.status !== 'DELIVERED' && canDeliver && dispatchable()) {
                      <button type="button" class="btn-secondary btn-sm" (click)="deliver(l)"><mat-icon>local_shipping</mat-icon> Deliver</button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (unplanned().length) {
          <p class="mt-2 text-xs text-amber-700">Not yet planned: {{ unplanned().join(', ') }}</p>
        }
      }
    </div>
  `,
})
export class DeliveryPlanCardComponent implements OnInit {
  @Input({ required: true }) orderId!: string;
  /** Order status, to decide whether the plan can still change and lots can be delivered. */
  @Input() status = '';

  private readonly orders = inject(SaleOrderService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  protected readonly canEdit = this.permissions.has(PERMISSIONS.SO_EDIT);
  protected readonly canDeliver = this.permissions.has(PERMISSIONS.DELIVERY_CREATE);
  protected readonly today = todayIso();

  protected readonly plan = signal<DeliveryPlan | null>(null);
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);
  protected readonly rows = signal<EditRow[]>([]);
  private readonly version = signal(0);

  protected readonly editableStatus = computed(() => !['CANCELLED', 'FULFILLED'].includes(this.status));
  protected readonly dispatchable = computed(() => ['CONFIRMED', 'PARTIALLY_FULFILLED'].includes(this.status));
  protected readonly unplanned = computed(() =>
    (this.plan()?.items ?? []).filter((i) => i.unplannedQuantity > 0).map((i) => `${i.productName} ${i.unplannedQuantity} ${i.uom ?? ''}`.trim()),
  );

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    this.orders.deliveryPlan(this.orderId).subscribe({
      next: (res) => (res.success ? this.plan.set(res.data) : this.toast.error(res.error.message)),
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected itemName(itemId: string): string {
    const it = this.plan()?.items.find((i) => i.id === itemId);
    return it ? `${it.productName}${it.uom ? ` (${it.uom})` : ''}` : '';
  }

  protected touch(): void {
    this.version.update((v) => v + 1);
  }

  protected plannedFor(itemId: string): number {
    this.version();
    return this.rows().filter((r) => r.saleOrderItemId === itemId).reduce((s, r) => s + (+r.quantity || 0), 0);
  }

  protected startEdit(): void {
    const p = this.plan();
    if (!p) return;
    const existing = p.lots.map((l) => ({ saleOrderItemId: l.saleOrderItemId, scheduleDate: l.scheduleDate, quantity: l.quantity, deliveryAddress: l.deliveryAddress ?? '', remarks: l.remarks ?? '' }));
    // First time: one lot per item for the full quantity, on the expected date, as a starting point to split.
    const start = existing.length
      ? existing
      : p.items.map((i) => ({ saleOrderItemId: i.id, scheduleDate: p.order.expectedDeliveryDate ?? this.today, quantity: Number(i.quantity), deliveryAddress: '', remarks: '' }));
    this.rows.set(start);
    this.editing.set(true);
  }

  protected addRow(): void {
    const p = this.plan();
    if (!p) return;
    const first = p.items.find((i) => this.plannedFor(i.id) < Number(i.quantity)) ?? p.items[0];
    if (!first) return;
    this.rows.update((r) => [...r, { saleOrderItemId: first.id, scheduleDate: this.today, quantity: Math.max(0, Number(first.quantity) - this.plannedFor(first.id)), deliveryAddress: '', remarks: '' }]);
  }

  protected removeRow(i: number): void {
    this.rows.update((r) => r.filter((_, idx) => idx !== i));
  }

  protected save(): void {
    const rows = this.rows().filter((r) => +r.quantity > 0);
    if (rows.some((r) => !r.scheduleDate)) return this.toast.error('Enter a date on every lot.');
    for (const it of this.plan()?.items ?? []) {
      if (this.plannedFor(it.id) - Number(it.quantity) > 0.0001) return this.toast.error(`${it.productName}: planned more than ordered.`);
    }
    this.saving.set(true);
    this.orders
      .saveDeliveryPlan(this.orderId, {
        rows: rows.map((r) => ({ saleOrderItemId: r.saleOrderItemId, scheduleDate: r.scheduleDate, quantity: +r.quantity, deliveryAddress: r.deliveryAddress || undefined, remarks: r.remarks || undefined })),
      })
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          if (!res.success) return this.toast.error(res.error.message);
          this.plan.set(res.data);
          this.editing.set(false);
          this.toast.success('Delivery plan saved.');
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  /** Opens a new delivery for just this lot: its item, pending quantity and address filled in. */
  protected deliver(l: DeliveryPlanLot): void {
    void this.router.navigate(['/sales/deliveries', 'new'], {
      queryParams: { saleOrderId: this.orderId, itemId: l.saleOrderItemId, qty: l.pendingQuantity, address: l.deliveryAddress || null },
    });
  }
}
