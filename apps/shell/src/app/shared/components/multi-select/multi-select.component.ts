import { Component, ElementRef, HostListener, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

export interface MultiSelectOption {
  id: string;
  label: string;
}

/**
 * A checkbox dropdown for "pick any of these" filters — Customer Type,
 * Division, Contact Person, Sales Person, Product Type. A native
 * `<select multiple>` needs ctrl/cmd-click to pick more than one and shows no
 * summary of what is selected once the box scrolls out of view; this shows a
 * plain button ("3 selected") and keeps the panel open across clicks so
 * several boxes can be ticked in one pass.
 */
@Component({
  selector: 'app-multi-select',
  imports: [MatIconModule],
  template: `
    <div class="relative">
      <button
        type="button"
        class="form-select form-select-sm flex w-full items-center justify-between gap-1 text-left"
        (click)="open.set(!open())"
      >
        <span class="truncate">{{ summary() }}</span>
        <mat-icon class="!h-4 !w-4 !text-[16px] !leading-4 text-gray-400">{{ open() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>

      @if (open()) {
        <div class="absolute z-20 mt-1 max-h-64 w-64 overflow-y-auto rounded-theme border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-gray-900">
          @if (options().length === 0) {
            <p class="px-2 py-1.5 text-xs text-gray-400">Nothing to choose from.</p>
          } @else {
            <label class="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
              <input type="checkbox" class="h-4 w-4 accent-[var(--app-accent)]" [checked]="allSelected()" (change)="toggleAll()" />
              <span class="font-medium">All</span>
            </label>
            <div class="my-1 border-t border-gray-100 dark:border-gray-800"></div>
            @for (option of options(); track option.id) {
              <label class="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
                <input
                  type="checkbox"
                  class="h-4 w-4 accent-[var(--app-accent)]"
                  [checked]="isSelected(option.id)"
                  (change)="toggle(option.id)"
                />
                <span class="truncate">{{ option.label }}</span>
              </label>
            }
          }
          <div class="mt-1 flex justify-end border-t border-gray-100 pt-1 dark:border-gray-800">
            <button type="button" class="btn-tertiary btn-sm" (click)="clear()">Clear</button>
          </div>
        </div>
      }
    </div>
  `,
})
export class MultiSelectComponent {
  private readonly elementRef = inject(ElementRef);

  readonly options = input<MultiSelectOption[]>([]);
  readonly selected = input<string[]>([]);
  readonly placeholder = input('All');

  readonly selectedChange = output<string[]>();

  protected readonly open = signal(false);

  protected readonly allSelected = computed(() => this.options().length > 0 && this.selected().length === this.options().length);

  protected readonly summary = computed(() => {
    const count = this.selected().length;
    if (count === 0) return this.placeholder();
    if (count === 1) return this.options().find((o) => o.id === this.selected()[0])?.label ?? '1 selected';
    return `${count} selected`;
  });

  protected isSelected(id: string): boolean {
    return this.selected().includes(id);
  }

  protected toggle(id: string): void {
    const current = this.selected();
    this.selectedChange.emit(current.includes(id) ? current.filter((v) => v !== id) : [...current, id]);
  }

  protected toggleAll(): void {
    this.selectedChange.emit(this.allSelected() ? [] : this.options().map((o) => o.id));
  }

  protected clear(): void {
    this.selectedChange.emit([]);
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.elementRef.nativeElement.contains(event.target)) this.open.set(false);
  }
}
