import { Directive, Input, TemplateRef, inject } from '@angular/core';

/**
 * Marks an `<ng-template>` as the custom cell renderer for one column of
 * `<app-data-table>`, e.g.:
 *
 * ```html
 * <app-data-table [columns]="columns" [rows]="rows">
 *   <ng-template appDataTableCell="status" let-row>
 *     <app-status-chip [status]="row.status" variant="lead-status" />
 *   </ng-template>
 * </app-data-table>
 * ```
 */
@Directive({
  selector: 'ng-template[appDataTableCell]',
})
export class DataTableCellDirective {
  @Input('appDataTableCell') column = '';
  readonly templateRef = inject(TemplateRef<{ $implicit: unknown }>);
}
