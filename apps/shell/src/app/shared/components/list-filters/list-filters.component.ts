import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

/** One option in a select-style filter. */
export interface FilterOption {
  value: string;
  label: string;
}

export type FilterKind = 'select' | 'date' | 'text';

export interface FilterDef {
  key: string;
  label: string;
  kind: FilterKind;
  /** Required for `select`. */
  options?: FilterOption[];
  /** Shown in the always-visible row rather than the advanced panel. */
  primary?: boolean;
  placeholder?: string;
}

/** Current values, keyed by `FilterDef.key`. Empty string means "not set". */
export type FilterValues = Record<string, string>;

/**
 * The filter bar shared by every transaction list.
 *
 * One always-visible row (search + the one or two filters people reach for
 * constantly) with everything else behind a Filters toggle, so a screen that
 * offers eight filters does not spend eight controls' worth of vertical space
 * before the first row of data. The count on the toggle is what makes a
 * collapsed panel honest — a filter you cannot see is otherwise a filter you
 * forget is applied.
 */
@Component({
  selector: 'app-list-filters',
  imports: [FormsModule, MatIconModule],
  template: `
    <div class="theme-card flex flex-col gap-3 bg-white p-4 dark:bg-gray-900">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <label class="form-field-icon w-full lg:w-96">
          <mat-icon>search</mat-icon>
          <input
            type="search"
            class="form-input"
            [placeholder]="searchPlaceholder()"
            [ngModel]="values()['search'] ?? ''"
            (ngModelChange)="set('search', $event)"
          />
        </label>

        <div class="flex flex-wrap items-center gap-2">
          @for (filter of primaryFilters(); track filter.key) {
            <select
              class="form-select form-select-sm w-auto"
              [attr.aria-label]="filter.label"
              [ngModel]="values()[filter.key] ?? ''"
              (ngModelChange)="set(filter.key, $event)"
            >
              <option value="">{{ filter.label }}: All</option>
              @for (option of filter.options ?? []; track option.value) {
                <option [value]="option.value">{{ option.label }}</option>
              }
            </select>
          }

          @if (advancedFilters().length > 0) {
            <button
              type="button"
              class="btn-secondary btn-sm"
              [attr.aria-expanded]="expanded()"
              (click)="expanded.set(!expanded())"
            >
              <mat-icon>tune</mat-icon>
              Filters
              @if (advancedCount() > 0) {
                <span class="ml-1 rounded-full bg-[var(--app-accent)] px-1.5 text-[11px] font-semibold text-white">
                  {{ advancedCount() }}
                </span>
              }
            </button>
          }

          @if (activeCount() > 0) {
            <button type="button" class="btn-tertiary btn-sm" (click)="clearAll()">
              <mat-icon>close</mat-icon>
              Clear
            </button>
          }
        </div>
      </div>

      @if (expanded() && advancedFilters().length > 0) {
        <div class="grid grid-cols-1 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2 lg:grid-cols-4 dark:border-gray-800">
          @for (filter of advancedFilters(); track filter.key) {
            <div>
              <label class="form-label" [for]="'flt-' + filter.key">{{ filter.label }}</label>
              @switch (filter.kind) {
                @case ('select') {
                  <select
                    [id]="'flt-' + filter.key"
                    class="form-select"
                    [ngModel]="values()[filter.key] ?? ''"
                    (ngModelChange)="set(filter.key, $event)"
                  >
                    <option value="">All</option>
                    @for (option of filter.options ?? []; track option.value) {
                      <option [value]="option.value">{{ option.label }}</option>
                    }
                  </select>
                }
                @case ('date') {
                  <input
                    [id]="'flt-' + filter.key"
                    type="date"
                    class="form-input"
                    [ngModel]="values()[filter.key] ?? ''"
                    (ngModelChange)="set(filter.key, $event)"
                  />
                }
                @default {
                  <input
                    [id]="'flt-' + filter.key"
                    type="text"
                    class="form-input"
                    [placeholder]="filter.placeholder ?? ''"
                    [ngModel]="values()[filter.key] ?? ''"
                    (ngModelChange)="set(filter.key, $event)"
                  />
                }
              }
            </div>
          }
        </div>
      }

      <!-- Applied filters stay visible as chips even when the panel is shut, so
           an empty result set is never a mystery. -->
      @if (activeChips().length > 0) {
        <div class="flex flex-wrap items-center gap-1.5">
          @for (chip of activeChips(); track chip.key) {
            <span class="filter-chip">
              <span class="text-gray-500 dark:text-gray-400">{{ chip.label }}:</span>
              {{ chip.display }}
              <button type="button" [attr.aria-label]="'Remove ' + chip.label + ' filter'" (click)="set(chip.key, '')">
                <mat-icon class="text-[14px]">close</mat-icon>
              </button>
            </span>
          }
        </div>
      }
    </div>
  `,
})
export class ListFiltersComponent {
  readonly filters = input<FilterDef[]>([]);
  readonly values = input<FilterValues>({});
  readonly searchPlaceholder = input('Search...');

  readonly valuesChange = output<FilterValues>();

  protected readonly expanded = signal(false);

  protected readonly primaryFilters = computed(() => this.filters().filter((f) => f.primary && f.kind === 'select'));
  protected readonly advancedFilters = computed(() => this.filters().filter((f) => !f.primary));

  /** Search is deliberately excluded — it has its own visible box. */
  protected readonly activeCount = computed(
    () => Object.entries(this.values()).filter(([key, v]) => key !== 'search' && v).length,
  );

  protected readonly advancedCount = computed(() => {
    const advanced = new Set(this.advancedFilters().map((f) => f.key));
    return Object.entries(this.values()).filter(([key, v]) => advanced.has(key) && v).length;
  });

  protected readonly activeChips = computed(() => {
    const values = this.values();
    return this.filters()
      .filter((f) => values[f.key])
      .map((f) => ({
        key: f.key,
        label: f.label,
        // A select shows its option's label, not the raw id it sends.
        display: f.kind === 'select' ? (f.options?.find((o) => o.value === values[f.key])?.label ?? values[f.key]) : values[f.key],
      }));
  });

  protected set(key: string, value: string): void {
    this.valuesChange.emit({ ...this.values(), [key]: value ?? '' });
  }

  protected clearAll(): void {
    // Search is left alone: it is visible and typed, so wiping it on "Clear
    // filters" reads as the app losing the user's input.
    const cleared: FilterValues = {};
    if (this.values()['search']) cleared['search'] = this.values()['search']!;
    this.valuesChange.emit(cleared);
  }
}
