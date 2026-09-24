import { Component, DestroyRef, ElementRef, HostListener, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';

import type { Customer } from '../../../features/crm/models/customer.models';
import { CustomerService } from '../../../features/crm/services/customer.service';

const MIN_SEARCH_LENGTH = 2;
const MAX_RESULTS = 15;
const DEBOUNCE_MS = 300;

/**
 * Server-side, debounced Customer picker — the single reusable replacement
 * for every plain `<select>` of customers in the app. Tenants routinely have
 * 1,000+ customers, so nothing here ever loads the full list; it only ever
 * fetches the up-to-{@link MAX_RESULTS} rows matching what's been typed,
 * searching Customer No., Short Code, and Customer Name at once. Used
 * identically for Lead/Opportunity Add-Edit customer fields and for
 * dashboard/list customer filters.
 */
@Component({
  selector: 'app-customer-search',
  imports: [MatIconModule],
  template: `
    <div class="customer-search">
      @if (current(); as c) {
        <div class="customer-search-selected">
          <div class="customer-search-selected-info">
            <span class="customer-search-code">{{ c.customerCode }}</span>
            @if (c.shortCode) {
              <span class="customer-search-shortcode">{{ c.shortCode }}</span>
            }
            <span class="customer-search-name">{{ c.customerName }}</span>
          </div>
          <button type="button" class="btn-tertiary btn-sm" (click)="clear()">Change</button>
        </div>
      } @else {
        <div class="customer-search-input-wrap">
          <mat-icon class="customer-search-icon">search</mat-icon>
          <input
            type="text"
            class="form-input customer-search-input"
            [placeholder]="placeholder()"
            [value]="term()"
            (input)="onInput($any($event.target).value)"
            (focus)="open.set(true)"
          />
          @if (open()) {
            <div class="customer-search-panel">
              @if (loading()) {
                <p class="customer-search-hint">Searching…</p>
              } @else if (term().trim().length < MIN_SEARCH_LENGTH) {
                <p class="customer-search-hint">Type at least {{ MIN_SEARCH_LENGTH }} characters to search.</p>
              } @else if (results().length === 0) {
                <p class="customer-search-hint">No customers found.</p>
              } @else {
                @for (r of results(); track r.id) {
                  <button type="button" class="customer-search-option" (click)="select(r)">
                    <span class="customer-search-code">{{ r.customerCode }}</span>
                    @if (r.shortCode) {
                      <span class="customer-search-shortcode">{{ r.shortCode }}</span>
                    }
                    <span class="customer-search-name">{{ r.customerName }}</span>
                  </button>
                }
              }
            </div>
          }
        </div>
      }
    </div>
  `,
  styleUrl: './customer-search.component.scss',
})
export class CustomerSearchComponent {
  private readonly elementRef = inject(ElementRef);
  private readonly customerService = inject(CustomerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchTerms = new Subject<string>();

  protected readonly MIN_SEARCH_LENGTH = MIN_SEARCH_LENGTH;

  /** The currently-selected customer id, or null/empty for none. Set this from the caller's model on load (edit mode). */
  readonly customerId = input<string | null>(null);
  /**
   * Optional preloaded customer to render immediately (e.g. the record's
   * already-loaded `customer` relation) so re-selecting on edit doesn't need
   * a round trip just to show what's already chosen.
   */
  readonly selectedCustomer = input<Customer | null>(null);
  readonly placeholder = input('Search Customer No / Short Code / Customer Name');
  /** Restrict results to active customers only — off by default so historical records can still be found. */
  readonly activeOnly = input(false);

  readonly customerIdChange = output<string | null>();
  readonly customerSelected = output<Customer | null>();

  protected readonly term = signal('');
  protected readonly results = signal<Customer[]>([]);
  protected readonly loading = signal(false);
  protected readonly open = signal(false);
  protected readonly current = signal<Customer | null>(null);

  constructor() {
    effect(() => {
      const preload = this.selectedCustomer();
      if (preload) this.current.set(preload);
    });

    this.searchTerms
      .pipe(
        debounceTime(DEBOUNCE_MS),
        distinctUntilChanged(),
        switchMap((term) => {
          const trimmed = term.trim();
          if (trimmed.length < MIN_SEARCH_LENGTH) return of<Customer[]>([]);
          this.loading.set(true);
          return this.customerService
            .list({ search: trimmed, pageSize: MAX_RESULTS, status: this.activeOnly() ? 'ACTIVE' : undefined })
            .pipe(
              map((res) => (res.success ? res.data.items : [])),
              catchError(() => of<Customer[]>([])),
            );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((items) => {
        this.results.set(items);
        this.loading.set(false);
      });
  }

  protected onInput(value: string): void {
    this.term.set(value);
    this.open.set(true);
    this.searchTerms.next(value);
  }

  protected select(customer: Customer): void {
    this.current.set(customer);
    this.open.set(false);
    this.term.set('');
    this.results.set([]);
    this.customerIdChange.emit(customer.id);
    this.customerSelected.emit(customer);
  }

  protected clear(): void {
    this.current.set(null);
    this.term.set('');
    this.results.set([]);
    this.customerIdChange.emit(null);
    this.customerSelected.emit(null);
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.elementRef.nativeElement.contains(event.target)) this.open.set(false);
  }
}
