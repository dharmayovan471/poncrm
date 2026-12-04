import { Pipe, type PipeTransform, inject } from '@angular/core';

import { UnitService, type UnitKind } from './unit.service';

/**
 * `{{ line.productId | unit }}` → "Kg". With the line's own unit id it wins:
 * `{{ line.productId | unit: 'purchase' : line.uomId }}`.
 *
 * Impure on purpose: the unit map arrives asynchronously and the lookup is a
 * plain object read.
 */
@Pipe({ name: 'unit', pure: false })
export class UnitPipe implements PipeTransform {
  private readonly units = inject(UnitService);
  transform(productId: string | null | undefined, kind: UnitKind = 'stock', lineUomId?: string | null): string {
    return (lineUomId ? this.units.code(lineUomId) : '') || this.units.forProduct(productId, kind);
  }
}

/** `{{ uomId | uomCode }}` → "Nos". */
@Pipe({ name: 'uomCode', pure: false })
export class UomCodePipe implements PipeTransform {
  private readonly units = inject(UnitService);
  transform(uomId: string | null | undefined): string {
    return this.units.code(uomId);
  }
}
