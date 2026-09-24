import { Component, Input } from '@angular/core';
import { MatChipsModule } from '@angular/material/chips';

export type StatusChipVariant =
  | 'lead-status'
  | 'lead-temperature'
  | 'followup-status'
  | 'supplier-status'
  | 'po-status'
  | 'grn-status'
  | 'feasibility-status'
  | 'sales-quotation-status'
  | 'sale-order-status'
  | 'delivery-status'
  | 'sales-invoice-status'
  | 'negotiation-status'
  | 'salary-structure-status';

const COLOR_CLASS_MAP: Record<StatusChipVariant, Record<string, string>> = {
  'lead-status': {
    NEW: 'app-chip-blue',
    CONTACTED: 'app-chip-amber',
    QUALIFIED: 'app-chip-purple',
    CONVERTED: 'app-chip-green',
    LOST: 'app-chip-grey',
  },
  'lead-temperature': {
    HOT: 'app-chip-red',
    WARM: 'app-chip-orange',
    COLD: 'app-chip-blue',
  },
  'followup-status': {
    PENDING: 'app-chip-blue',
    COMPLETED: 'app-chip-green',
    RESCHEDULED: 'app-chip-amber',
    CANCELLED: 'app-chip-grey',
  },
  'supplier-status': {
    ACTIVE: 'app-chip-green',
    INACTIVE: 'app-chip-grey',
    BLOCKED: 'app-chip-red',
  },
  'po-status': {
    DRAFT: 'app-chip-grey',
    SUBMITTED: 'app-chip-blue',
    PENDING_APPROVAL: 'app-chip-amber',
    APPROVED: 'app-chip-purple',
    PARTIALLY_RECEIVED: 'app-chip-orange',
    FULLY_RECEIVED: 'app-chip-green',
    CLOSED: 'app-chip-grey',
    CANCELLED: 'app-chip-red',
  },
  'grn-status': {
    DRAFT: 'app-chip-grey',
    POSTED: 'app-chip-green',
    CANCELLED: 'app-chip-red',
  },
  'feasibility-status': {
    NOT_STARTED: 'app-chip-grey',
    IN_REVIEW: 'app-chip-blue',
    INFO_REQUIRED: 'app-chip-amber',
    FEASIBLE: 'app-chip-green',
    PARTIALLY_FEASIBLE: 'app-chip-orange',
    NOT_FEASIBLE: 'app-chip-red',
    APPROVED: 'app-chip-purple',
  },
  'sales-quotation-status': {
    DRAFT: 'app-chip-grey',
    SENT: 'app-chip-blue',
    ACCEPTED: 'app-chip-green',
    REJECTED: 'app-chip-red',
    EXPIRED: 'app-chip-orange',
    CONVERTED: 'app-chip-purple',
  },
  'sale-order-status': {
    DRAFT: 'app-chip-grey',
    PENDING_APPROVAL: 'app-chip-amber',
    CONFIRMED: 'app-chip-purple',
    PARTIALLY_FULFILLED: 'app-chip-orange',
    FULFILLED: 'app-chip-green',
    CANCELLED: 'app-chip-red',
  },
  'delivery-status': {
    DRAFT: 'app-chip-grey',
    POSTED: 'app-chip-green',
    CANCELLED: 'app-chip-red',
  },
  'sales-invoice-status': {
    DRAFT: 'app-chip-grey',
    ISSUED: 'app-chip-blue',
    PARTIALLY_PAID: 'app-chip-amber',
    PAID: 'app-chip-green',
    CANCELLED: 'app-chip-red',
  },
  'negotiation-status': {
    OPEN: 'app-chip-blue',
    UNDER_DISCUSSION: 'app-chip-blue',
    CUSTOMER_COUNTER_OFFER: 'app-chip-orange',
    INTERNAL_REVIEW: 'app-chip-amber',
    APPROVED: 'app-chip-purple',
    ACCEPTED: 'app-chip-green',
    REJECTED: 'app-chip-red',
    CLOSED: 'app-chip-grey',
  },
  'salary-structure-status': {
    DRAFT: 'app-chip-grey',
    ACTIVE: 'app-chip-green',
    // Superseded is not a failure — it is the normal end of a structure's life
    // once a revision takes over, so it reads neutral rather than red.
    SUPERSEDED: 'app-chip-blue',
    CANCELLED: 'app-chip-red',
  },
};

/** Small presentational colored Material chip for a lead/temperature/follow-up status enum value. */
@Component({
  selector: 'app-status-chip',
  imports: [MatChipsModule],
  template: `<mat-chip-set><mat-chip [class]="chipClass" disableRipple>{{ label }}</mat-chip></mat-chip-set>`,
  styleUrl: './status-chip.component.scss',
})
export class StatusChipComponent {
  @Input({ required: true }) status = '';
  @Input({ required: true }) variant: StatusChipVariant = 'lead-status';

  protected get chipClass(): string {
    return COLOR_CLASS_MAP[this.variant]?.[this.status] ?? 'app-chip-grey';
  }

  /** The enum value is a wire format; the chip shows it as words. */
  protected get label(): string {
    return this.status.replace(/_/g, ' ');
  }
}
