import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Currency, ExchangeRateRow, ResolvedRate } from '../models/currency.models';
import { CurrencyService, ExchangeRateService } from '../services/currency.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-currencies',
  imports: [DatePipe, FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './currencies.component.html',
})
export class CurrenciesComponent {
  private readonly currencyService = inject(CurrencyService);
  private readonly rateService = inject(ExchangeRateService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly currencies = signal<Currency[]>([]);
  protected readonly rates = signal<ExchangeRateRow[]>([]);
  protected readonly ratesLoading = signal(false);

  protected readonly baseCurrency = computed(() => this.currencies().find((c) => c.isBaseCurrency) ?? null);

  // Add-currency form
  protected readonly addingCurrency = signal(false);
  protected readonly newCode = signal('');
  protected readonly newName = signal('');
  protected readonly newSymbol = signal('');
  protected readonly newDecimals = signal(2);

  // Add-rate form
  protected readonly addingRate = signal(false);
  protected readonly rateFrom = signal('');
  protected readonly rateTo = signal('');
  protected readonly rateValue = signal<number | null>(null);
  protected readonly rateDate = signal(new Date().toISOString().slice(0, 10));
  protected readonly rateSource = signal('');

  // Rate lookup
  protected readonly lookupFrom = signal('');
  protected readonly lookupTo = signal('');
  protected readonly lookupDate = signal(new Date().toISOString().slice(0, 10));
  protected readonly lookupResult = signal<ResolvedRate | null>(null);
  protected readonly lookupError = signal<string | null>(null);

  constructor() {
    this.load();
  }

  private load(): void {
    this.state.set('loading');
    this.currencyService.list({ pageSize: 100, sortBy: 'code', sortDir: 'asc' }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.currencies.set(res.data.items);
        this.state.set('ready');
        this.loadRates();
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  private loadRates(): void {
    this.ratesLoading.set(true);
    this.rateService.list({ pageSize: 100, sortBy: 'effectiveDate', sortDir: 'desc' }).subscribe({
      next: (res) => {
        this.ratesLoading.set(false);
        if (res.success) this.rates.set(res.data.items);
      },
      error: () => this.ratesLoading.set(false),
    });
  }

  /* ---------------- Currencies ---------------- */

  protected startAddCurrency(): void {
    this.addingCurrency.set(true);
    this.newCode.set('');
    this.newName.set('');
    this.newSymbol.set('');
    this.newDecimals.set(2);
  }

  protected saveCurrency(): void {
    const code = this.newCode().trim();
    const name = this.newName().trim();
    if (code.length !== 3 || !name) {
      this.toast.error('A currency needs a 3-letter ISO code and a name.');
      return;
    }
    this.busy.set(true);
    this.currencyService
      .create({
        code,
        name,
        symbol: this.newSymbol().trim() || undefined,
        decimalPlaces: Number(this.newDecimals()),
        // The first currency created has to be the base — there is nothing to
        // report against otherwise.
        isBaseCurrency: this.currencies().length === 0,
        isActive: true,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success(`${res.data.code} added.`);
            this.addingCurrency.set(false);
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected promote(currency: Currency): void {
    confirmDialog(this.dialog, {
      title: 'Change base currency',
      message: `Make ${currency.code} the base currency? ${this.baseCurrency()?.code ?? 'The current base'} will be demoted, and reporting totals will be expressed in ${currency.code}.`,
      confirmLabel: 'Make base',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.currencyService.update(currency.id, { isBaseCurrency: true }).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success(`${currency.code} is now the base currency.`);
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  protected toggleActive(currency: Currency): void {
    this.currencyService.update(currency.id, { isActive: !currency.isActive }).subscribe({
      next: (res) => {
        if (res.success) this.load();
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeCurrency(currency: Currency): void {
    confirmDialog(this.dialog, {
      title: 'Delete currency',
      message: `Delete ${currency.code} — ${currency.name}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.currencyService.delete(currency.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Currency deleted.');
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Rates ---------------- */

  protected startAddRate(): void {
    this.addingRate.set(true);
    const base = this.baseCurrency();
    const other = this.currencies().find((c) => !c.isBaseCurrency);
    this.rateFrom.set(other?.id ?? '');
    this.rateTo.set(base?.id ?? '');
    this.rateValue.set(null);
    this.rateSource.set('');
  }

  protected saveRate(): void {
    const from = this.rateFrom();
    const to = this.rateTo();
    const rate = Number(this.rateValue());
    if (!from || !to || !rate || rate <= 0) {
      this.toast.error('Pick both currencies and enter a rate above zero.');
      return;
    }
    this.busy.set(true);
    this.rateService
      .create({ fromCurrencyId: from, toCurrencyId: to, rate, effectiveDate: this.rateDate(), source: this.rateSource().trim() || undefined })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success('Rate recorded.');
            this.addingRate.set(false);
            this.loadRates();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected removeRate(rate: ExchangeRateRow): void {
    confirmDialog(this.dialog, {
      title: 'Delete rate',
      message: `Delete the ${rate.fromCode}→${rate.toCode} rate effective ${rate.effectiveDate}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.rateService.delete(rate.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Rate deleted.');
            this.loadRates();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Lookup ---------------- */

  protected lookup(): void {
    const from = this.lookupFrom();
    const to = this.lookupTo();
    if (!from || !to) {
      this.toast.error('Pick both currencies.');
      return;
    }
    this.lookupResult.set(null);
    this.lookupError.set(null);
    this.rateService.resolve(from, to, this.lookupDate()).subscribe({
      next: (res) => {
        if (res.success) this.lookupResult.set(res.data);
        else this.lookupError.set(res.error.message);
      },
      error: (err: unknown) => this.lookupError.set(extractApiError(err).message),
    });
  }

  protected codeOf(id: string): string {
    return this.currencies().find((c) => c.id === id)?.code ?? '';
  }
}
