import { Component, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { RETURN_REASONS, createPurchaseReturnSchema, type CreatePurchaseReturnInput } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { GrnListRow, ReturnableLine } from '../models/purchase.models';
import { GrnService, PurchaseReturnService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'selecting-grn' | 'loading' | 'ready' | 'error';

const round = (value: number) => Math.round(value * 100) / 100;

@Component({
  selector: 'app-purchase-return-form',
  imports: [UnitPipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './purchase-return-form.component.html',
})
export class PurchaseReturnFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly grnService = inject(GrnService);
  private readonly returnService = inject(PurchaseReturnService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly returnReasons = RETURN_REASONS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly postedGrns = signal<GrnListRow[]>([]);
  protected readonly selectedGrnId = signal<string | null>(null);
  protected readonly grnNumber = signal('');
  protected readonly lines = signal<ReturnableLine[]>([]);

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    returnDate: [new Date().toISOString().slice(0, 10), Validators.required],
    reason: ['DAMAGED', Validators.required],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  protected readonly totals = computed(() => {
    this.linesVersion();
    let quantity = 0;
    let value = 0;
    for (const control of this.items.controls) {
      const v = control.value as Record<string, unknown>;
      const qty = Number(v['quantity']) || 0;
      quantity += qty;
      value += round(qty * (Number(v['unitRate']) || 0));
    }
    return { quantity: round(quantity), value: round(value) };
  });

  /** Lines with a quantity above what the receipt still allows back. */
  protected lineOverReturnable(index: number): boolean {
    const qty = Number((this.items.at(index).value as Record<string, unknown>)['quantity']) || 0;
    const line = this.lines()[index];
    return !!line && qty > line.returnableQuantity;
  }

  protected readonly hasAnyQuantity = computed(() => {
    this.linesVersion();
    return this.items.controls.some((c) => Number((c.value as Record<string, unknown>)['quantity']) > 0);
  });

  constructor() {
    this.bootstrap(this.route.snapshot.queryParamMap.get('grnId'));
  }

  protected fieldError = fieldError;

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  private bootstrap(preselectedGrnId: string | null): void {
    this.grnService.list({ status: 'POSTED', pageSize: 100 }).subscribe({
      next: (res) => {
        if (res.success) this.postedGrns.set(res.data.items);
        if (preselectedGrnId) {
          this.selectGrn(preselectedGrnId);
        } else {
          this.state.set('selecting-grn');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected selectGrn(grnId: string): void {
    if (!grnId) return;
    this.state.set('loading');
    this.grnService.returnableLines(grnId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const { grn, lines } = res.data;
        if (lines.length === 0) {
          this.errorMessage.set(
            `Receipt ${grn.grnNumber} has nothing left to return — every accepted unit has already been sent back.`,
          );
          this.state.set('error');
          return;
        }

        this.selectedGrnId.set(grn.id);
        this.grnNumber.set(grn.grnNumber);
        this.lines.set(lines);

        this.items.clear();
        for (const line of lines) {
          this.items.push(
            this.fb.group({
              grnItemId: [line.id],
              productId: [line.productId],
              // Start at zero — the user opts in per line to what is going back.
              quantity: [0],
              unitRate: [Number(line.unitRate)],
              batchNumber: [line.batchNumber ?? ''],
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

  protected returnAll(index: number): void {
    const line = this.lines()[index];
    if (!line) return;
    this.items.at(index).patchValue({ quantity: line.returnableQuantity });
    this.onLineChanged();
  }

  protected submit(): void {
    const grnId = this.selectedGrnId();
    if (!grnId) return;

    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      grnId,
      returnDate: raw['returnDate'],
      reason: raw['reason'],
      items: (raw['items'] as Record<string, unknown>[])
        .map((item) => {
          const line: Record<string, unknown> = {
            grnItemId: item['grnItemId'],
            productId: item['productId'],
            quantity: Number(item['quantity']),
            unitRate: Number(item['unitRate']),
          };
          if (item['batchNumber']) line['batchNumber'] = item['batchNumber'];
          if (item['remarks']) line['remarks'] = item['remarks'];
          return line;
        })
        // A zero line means "nothing going back for this item" — omit it.
        .filter((item) => Number(item['quantity']) > 0),
    };
    if (raw['remarks']) payload['remarks'] = raw['remarks'];

    const validation = zodValidate(createPurchaseReturnSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Enter a quantity on at least one line.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.returnService.createAndPost(validation.data as CreatePurchaseReturnInput).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.returnNumber} posted — stock reduced.`);
          void this.router.navigate(['/purchase/returns', res.data.id]);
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
    void this.router.navigate(['/purchase/returns']);
  }
}
