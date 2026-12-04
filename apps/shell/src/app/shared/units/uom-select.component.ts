import { Component, effect, forwardRef, inject, input, signal, untracked } from '@angular/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';

import { UnitService, type UnitKind } from './unit.service';

/**
 * Unit picker for a document line: `<app-uom-select formControlName="uomId" [productId]="…" kind="purchase" />`.
 *
 * When the product changes it fills in that product's purchase / sales /
 * stock unit, unless the user has already picked a different one.
 */
@Component({
  selector: 'app-uom-select',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => UomSelectComponent), multi: true }],
  template: `
    <select class="form-select form-select-sm" aria-label="Unit of measure" [disabled]="disabled()" [value]="value()" (change)="pick($any($event.target).value)" (blur)="onTouched()">
      <option value="">—</option>
      @for (u of units.list(); track u.id) {
        <option [value]="u.id" [selected]="u.id === value()">{{ u.code }}</option>
      }
    </select>
  `,
})
export class UomSelectComponent implements ControlValueAccessor {
  readonly productId = input<string | null | undefined>(null);
  readonly kind = input<UnitKind>('stock');

  protected readonly units = inject(UnitService);
  protected readonly value = signal('');
  protected readonly disabled = signal(false);
  /** The unit last filled in automatically, so a product change can replace it but not a user's own pick. */
  private autoValue = '';
  private onChange: (v: string | null) => void = () => undefined;
  protected onTouched: () => void = () => undefined;

  constructor() {
    effect(() => {
      const def = this.units.defaultUomId(this.productId(), this.kind());
      untracked(() => {
        const current = this.value();
        if (!def || def === current) return;
        if (current && current !== this.autoValue) return;
        this.autoValue = def;
        this.value.set(def);
        this.onChange(def);
      });
    });
  }

  protected pick(v: string): void {
    this.value.set(v);
    this.onChange(v || null);
  }

  writeValue(v: string | null): void {
    this.value.set(v ?? '');
  }

  registerOnChange(fn: (v: string | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }
}
