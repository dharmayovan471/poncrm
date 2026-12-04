import { Component, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createGrnSchema, type CreateGrnInput } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Product, PurchaseOrderListRow, ReceivableLine, Warehouse } from '../models/purchase.models';
import { GrnService, ProductService, PurchaseOrderService, WarehouseService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'selecting-po' | 'loading' | 'ready' | 'error';

const round = (value: number) => Math.round(value * 100) / 100;

@Component({
  selector: 'app-grn-form',
  imports: [UnitPipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './grn-form.component.html',
})
export class GrnFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly grnService = inject(GrnService);
  private readonly poService = inject(PurchaseOrderService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  /** Approved / partially-received POs are the only ones that can be received against. */
  protected readonly receivablePos = signal<PurchaseOrderListRow[]>([]);
  protected readonly selectedPoId = signal<string | null>(null);
  protected readonly poNumber = signal('');
  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly lines = signal<ReceivableLine[]>([]);
  private readonly productsById = signal<Map<string, Product>>(new Map());

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    grnDate: [new Date().toISOString().slice(0, 10), Validators.required],
    warehouseId: ['', Validators.required],
    vehicleNumber: [''],
    deliveryNoteNumber: [''],
    supplierInvoiceNumber: [''],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /** Preview of accepted value; the server recomputes on post. */
  protected readonly totals = computed(() => {
    this.linesVersion();
    let received = 0;
    let accepted = 0;
    let value = 0;
    for (const control of this.items.controls) {
      const v = control.value as Record<string, unknown>;
      const acceptedQty = Number(v['acceptedQuantity']) || 0;
      received += Number(v['receivedQuantity']) || 0;
      accepted += acceptedQty;
      value += round(acceptedQty * (Number(v['unitRate']) || 0));
    }
    return { received: round(received), accepted: round(accepted), value: round(value) };
  });

  /** Per-line disposition check, mirroring the Zod refine so the buyer sees it before submitting. */
  protected lineBalanced(index: number): boolean {
    const v = this.items.at(index).value as Record<string, unknown>;
    const received = Number(v['receivedQuantity']) || 0;
    const sum = (Number(v['acceptedQuantity']) || 0) + (Number(v['rejectedQuantity']) || 0) + (Number(v['damagedQuantity']) || 0);
    return round(sum) === round(received);
  }

  protected lineOverPending(index: number): boolean {
    const v = this.items.at(index).value as Record<string, unknown>;
    const line = this.lines()[index];
    if (!line) return false;
    return (Number(v['receivedQuantity']) || 0) > line.pendingQuantity;
  }

  constructor() {
    const preselected = this.route.snapshot.queryParamMap.get('purchaseOrderId');
    this.bootstrap(preselected);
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

  private bootstrap(preselectedPoId: string | null): void {
    forkJoin({
      approved: this.poService.list({ status: 'APPROVED', pageSize: 100 }),
      partial: this.poService.list({ status: 'PARTIALLY_RECEIVED', pageSize: 100 }),
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
      products: this.productService.list({ pageSize: 100 }),
    }).subscribe({
      next: ({ approved, partial, warehouses, products }) => {
        const rows = [...(approved.success ? approved.data.items : []), ...(partial.success ? partial.data.items : [])];
        this.receivablePos.set(rows);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);
        if (products.success) this.productsById.set(new Map(products.data.items.map((p) => [p.id, p])));

        if (preselectedPoId) {
          this.selectPo(preselectedPoId);
        } else {
          this.state.set('selecting-po');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected selectPo(purchaseOrderId: string): void {
    if (!purchaseOrderId) return;
    this.state.set('loading');
    this.poService.receivableLines(purchaseOrderId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const { purchaseOrder, lines } = res.data;
        if (lines.length === 0) {
          this.errorMessage.set(`Purchase order ${purchaseOrder.poNumber} has no outstanding quantity left to receive.`);
          this.state.set('error');
          return;
        }

        this.selectedPoId.set(purchaseOrder.id);
        this.poNumber.set(purchaseOrder.poNumber);
        this.lines.set(lines);
        this.form.patchValue({ warehouseId: purchaseOrder.warehouseId });

        this.items.clear();
        for (const line of lines) {
          this.items.push(
            this.fb.group({
              purchaseOrderItemId: [line.id],
              productId: [line.productId],
              // Default to receiving the full outstanding balance, all accepted.
              receivedQuantity: [line.pendingQuantity],
              acceptedQuantity: [line.pendingQuantity],
              rejectedQuantity: [0],
              damagedQuantity: [0],
              unitRate: [Number(line.unitRate)],
              batchNumber: [''],
              manufacturingDate: [''],
              expiryDate: [''],
              remarks: [''],
            }),
          );
        }
        this.onLineChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  /** Keeps accepted in step when the receiver edits the received quantity. */
  protected onReceivedChanged(index: number): void {
    const line = this.items.at(index);
    const received = Number(line.get('receivedQuantity')?.value) || 0;
    const rejected = Number(line.get('rejectedQuantity')?.value) || 0;
    const damaged = Number(line.get('damagedQuantity')?.value) || 0;
    line.patchValue({ acceptedQuantity: round(Math.max(0, received - rejected - damaged)) }, { emitEvent: false });
    this.onLineChanged();
  }

  protected submit(): void {
    const poId = this.selectedPoId();
    if (!poId) return;

    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      purchaseOrderId: poId,
      grnDate: raw['grnDate'],
      warehouseId: raw['warehouseId'],
      items: (raw['items'] as Record<string, unknown>[])
        .map((item) => {
          const line: Record<string, unknown> = {
            purchaseOrderItemId: item['purchaseOrderItemId'],
            productId: item['productId'],
            receivedQuantity: Number(item['receivedQuantity']),
            acceptedQuantity: Number(item['acceptedQuantity']),
            rejectedQuantity: Number(item['rejectedQuantity']) || 0,
            damagedQuantity: Number(item['damagedQuantity']) || 0,
            unitRate: Number(item['unitRate']),
          };
          for (const key of ['batchNumber', 'manufacturingDate', 'expiryDate', 'remarks']) {
            if (item[key]) line[key] = item[key];
          }
          return line;
        })
        // A zero-quantity line means "nothing arrived for this item" — omit it entirely.
        .filter((item) => Number(item['receivedQuantity']) > 0),
    };
    for (const key of ['vehicleNumber', 'deliveryNoteNumber', 'supplierInvoiceNumber', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }

    const validation = zodValidate(createGrnSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(
        validation.fieldErrors['items']?.[0] ?? 'Check the received quantities — accepted + rejected + damaged must equal received.',
      );
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.grnService.createAndPost(validation.data as CreateGrnInput).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.grnNumber} posted — stock updated.`);
          void this.router.navigate(['/purchase/grns', res.data.id]);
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
    void this.router.navigate(['/purchase/grns']);
  }
}
