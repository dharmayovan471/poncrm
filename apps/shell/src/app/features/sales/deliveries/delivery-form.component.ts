import { Component, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createDeliverySchema, type CreateDeliveryInput } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Product, Warehouse } from '../../purchase/models/purchase.models';
import { ProductService, WarehouseService } from '../../purchase/services/purchase.service';
import type { DeliverableLine, Driver, SaleOrderListRow, Transporter, Vehicle } from '../models/sales.models';
import { DeliveryService, DriverService, SaleOrderService, TransporterService, VehicleService } from '../services/sales.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'selecting-so' | 'loading' | 'ready' | 'error';

const round = (value: number) => Math.round(value * 100) / 100;

@Component({
  selector: 'app-delivery-form',
  imports: [UnitPipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './delivery-form.component.html',
})
export class DeliveryFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly deliveryService = inject(DeliveryService);
  private readonly orderService = inject(SaleOrderService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly transporterService = inject(TransporterService);
  private readonly vehicleService = inject(VehicleService);
  private readonly driverService = inject(DriverService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  /** Confirmed / partially-fulfilled orders are the only ones that can be delivered against. */
  protected readonly deliverableOrders = signal<SaleOrderListRow[]>([]);
  protected readonly selectedOrderId = signal<string | null>(null);
  protected readonly orderNumber = signal('');
  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly transporters = signal<Transporter[]>([]);
  protected readonly vehicles = signal<Vehicle[]>([]);
  protected readonly drivers = signal<Driver[]>([]);
  protected readonly lines = signal<DeliverableLine[]>([]);
  private readonly productsById = signal<Map<string, Product>>(new Map());

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    deliveryDate: [new Date().toISOString().slice(0, 10), Validators.required],
    warehouseId: ['', Validators.required],
    transporterId: [''],
    vehicleId: [''],
    driverId: [''],
    trackingNumber: [''],
    docketNumber: [''],
    ewayBillNumber: [''],
    qcReportDate: [''],
    qcVerifiedBy: [''],
    shippingAddress: [''],
    receivedByName: [''],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /** Preview of delivered value; the server recomputes on post. */
  protected readonly totals = computed(() => {
    this.linesVersion();
    let delivered = 0;
    let value = 0;
    for (const control of this.items.controls) {
      const v = control.value as Record<string, unknown>;
      const qty = Number(v['deliveredQuantity']) || 0;
      delivered += qty;
      value += round(qty * (Number(v['unitRate']) || 0));
    }
    return { delivered: round(delivered), value: round(value) };
  });

  protected lineOverPending(index: number): boolean {
    const v = this.items.at(index).value as Record<string, unknown>;
    const line = this.lines()[index];
    if (!line) return false;
    return (Number(v['deliveredQuantity']) || 0) > line.pendingQuantity;
  }

  constructor() {
    const preselected = this.route.snapshot.queryParamMap.get('saleOrderId');
    this.bootstrap(preselected);
  }

  /** Re-runs the same bootstrap the constructor did — the only path back from a load failure without leaving the page. */
  protected retry(): void {
    this.state.set('loading');
    this.errorMessage.set(null);
    this.bootstrap(this.route.snapshot.queryParamMap.get('saleOrderId'));
  }

  protected fieldError = fieldError;

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  protected productName(productId: string): string {
    return this.productsById().get(productId)?.productName ?? '—';
  }

  protected productSku(productId: string): string {
    return this.productsById().get(productId)?.sku ?? '';
  }

  private bootstrap(preselectedOrderId: string | null): void {
    forkJoin({
      confirmed: this.orderService.list({ status: 'CONFIRMED', pageSize: 100 }),
      partial: this.orderService.list({ status: 'PARTIALLY_FULFILLED', pageSize: 100 }),
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
      products: this.productService.list({ pageSize: 100 }),
      transporters: this.transporterService.list({ pageSize: 100, isActive: true }),
      vehicles: this.vehicleService.list({ pageSize: 100, isActive: true }),
      drivers: this.driverService.list({ pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ confirmed, partial, warehouses, products, transporters, vehicles, drivers }) => {
        const rows = [...(confirmed.success ? confirmed.data.items : []), ...(partial.success ? partial.data.items : [])];
        this.deliverableOrders.set(rows);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);
        if (products.success) this.productsById.set(new Map(products.data.items.map((p) => [p.id, p])));
        if (transporters.success) this.transporters.set(transporters.data.items);
        if (vehicles.success) this.vehicles.set(vehicles.data.items);
        if (drivers.success) this.drivers.set(drivers.data.items);

        if (preselectedOrderId) {
          this.selectOrder(preselectedOrderId);
        } else {
          this.state.set('selecting-so');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  /**
   * Opened from a Delivery Plan lot (?itemId=&qty=&address=): deliver just
   * that lot — its item and quantity, others at zero — to the lot's address.
   * Without those parameters the form behaves exactly as before.
   */
  private applyPlanLot(saleOrderId: string): void {
    const q = this.route.snapshot.queryParamMap;
    const itemId = q.get('itemId');
    if (!itemId || q.get('saleOrderId') !== saleOrderId) return;
    const lotQty = Number(q.get('qty'));
    this.lines().forEach((line, i) => {
      const deliver = line.id === itemId ? Math.min(lotQty > 0 ? lotQty : line.pendingQuantity, line.pendingQuantity) : 0;
      this.items.at(i).patchValue({ deliveredQuantity: deliver });
    });
    const address = q.get('address');
    if (address) this.form.patchValue({ shippingAddress: address });
  }

  protected selectOrder(saleOrderId: string): void {
    if (!saleOrderId) return;
    this.state.set('loading');
    this.orderService.deliverableLines(saleOrderId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const { saleOrder, lines } = res.data;
        if (lines.length === 0) {
          this.errorMessage.set(`Sale order ${saleOrder.orderNumber} has no outstanding quantity left to deliver.`);
          this.state.set('error');
          return;
        }

        this.selectedOrderId.set(saleOrder.id);
        this.orderNumber.set(saleOrder.orderNumber);
        this.lines.set(lines);
        this.form.patchValue({ warehouseId: saleOrder.warehouseId });

        this.items.clear();
        for (const line of lines) {
          this.items.push(
            this.fb.group({
              saleOrderItemId: [line.id],
              productId: [line.productId],
              // Default to delivering the full outstanding balance.
              deliveredQuantity: [line.pendingQuantity],
              unitRate: [Number(line.unitRate)],
              batchNumber: [''],
              remarks: [''],
            }),
          );
        }
        this.applyPlanLot(saleOrder.id);
        this.onLineChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected submit(): void {
    const orderId = this.selectedOrderId();
    if (!orderId) return;

    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      saleOrderId: orderId,
      deliveryDate: raw['deliveryDate'],
      warehouseId: raw['warehouseId'],
      items: (raw['items'] as Record<string, unknown>[])
        .map((item) => {
          const line: Record<string, unknown> = {
            saleOrderItemId: item['saleOrderItemId'],
            productId: item['productId'],
            deliveredQuantity: Number(item['deliveredQuantity']),
            unitRate: Number(item['unitRate']),
          };
          for (const key of ['batchNumber', 'remarks']) {
            if (item[key]) line[key] = item[key];
          }
          return line;
        })
        // A zero-quantity line means "nothing shipped for this item" — omit it entirely.
        .filter((item) => Number(item['deliveredQuantity']) > 0),
    };
    for (const key of ['transporterId', 'vehicleId', 'driverId', 'trackingNumber', 'docketNumber', 'ewayBillNumber', 'qcReportDate', 'qcVerifiedBy', 'shippingAddress', 'receivedByName', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }

    const validation = zodValidate(createDeliverySchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.deliveryService.createAndPost(validation.data as CreateDeliveryInput).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.deliveryNumber} posted — stock updated.`);
          void this.router.navigate(['/sales/deliveries', res.data.id]);
        } else {
          applyZodErrors(this.form, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const apiError = extractApiError(err);
        applyZodErrors(this.form, apiError.fieldErrors);
        this.toast.error(apiError.message);
      },
    });
  }

  protected cancel(): void {
    void this.router.navigate(['/sales/deliveries']);
  }
}
