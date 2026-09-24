import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Currency } from '../../purchase/models/currency.models';
import { CurrencyService } from '../../purchase/services/currency.service';
import { PriceListService } from '../services/sales.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-price-list-form',
  imports: [ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './price-list-form.component.html',
})
export class PriceListFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly priceListService = inject(PriceListService);
  private readonly currencyService = inject(CurrencyService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly priceListId = signal<string | null>(null);
  protected readonly isEdit = signal(false);
  protected readonly state = signal<LoadState>('loading');
  protected readonly saving = signal(false);
  protected readonly currencies = signal<Currency[]>([]);
  /** Set when editing a list that is already the default — the checkbox then explains it cannot simply be unticked. */
  protected readonly wasDefault = signal(false);

  protected readonly form = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    description: ['', Validators.maxLength(2000)],
    currencyId: [''],
    validFrom: [''],
    validTo: [''],
    isDefault: [false],
    isActive: [true],
  });

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    this.isEdit.set(!!id && id !== 'new');
    this.priceListId.set(this.isEdit() ? id : null);
    this.load();
  }

  protected load(): void {
    this.state.set('loading');

    // 100 is the currency endpoint's ceiling — a larger page is rejected outright.
    this.currencyService.list({ pageSize: 100, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) this.currencies.set(res.data.items);
      },
      error: () => {
        // A missing currency list is not fatal — the field is optional, and a
        // list with no currency simply inherits the tenant's own.
        this.currencies.set([]);
      },
    });

    if (!this.isEdit()) {
      this.state.set('ready');
      return;
    }

    this.priceListService.get(this.priceListId()!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.toast.error(res.error.message);
          this.state.set('error');
          return;
        }
        const list = res.data;
        this.wasDefault.set(list.isDefault);
        this.form.patchValue({
          code: list.code,
          name: list.name,
          description: list.description ?? '',
          currencyId: list.currencyId ?? '',
          validFrom: list.validFrom ?? '',
          validTo: list.validTo ?? '',
          isDefault: list.isDefault,
          isActive: list.isActive,
        });
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.toast.error(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.error('Fix the highlighted fields before saving.');
      return;
    }

    const raw = this.form.getRawValue();
    const body = {
      code: raw.code!.trim(),
      name: raw.name!.trim(),
      description: raw.description?.trim() || undefined,
      currencyId: raw.currencyId || undefined,
      validFrom: raw.validFrom || '',
      validTo: raw.validTo || '',
      isDefault: !!raw.isDefault,
      isActive: !!raw.isActive,
    };

    // Caught here as well as on the server: a window that ends before it starts
    // is the one mistake this form makes easy to make.
    if (body.validFrom && body.validTo && body.validFrom > body.validTo) {
      this.toast.error('Valid-to must be on or after valid-from.');
      return;
    }

    this.saving.set(true);
    const request = this.isEdit()
      ? this.priceListService.update(this.priceListId()!, body)
      : this.priceListService.create(body);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.toast.success(this.isEdit() ? 'Price list updated' : 'Price list created');
        void this.router.navigate(['/sales/price-lists', res.data.id]);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected cancel(): void {
    if (this.isEdit()) void this.router.navigate(['/sales/price-lists', this.priceListId()!]);
    else void this.router.navigate(['/sales/price-lists']);
  }

  protected invalid(control: string): boolean {
    const field = this.form.get(control);
    return !!field && field.invalid && field.touched;
  }
}
