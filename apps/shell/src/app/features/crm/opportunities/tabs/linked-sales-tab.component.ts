import { DatePipe } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import { StatusChipComponent } from '../../../../shared/components/status-chip/status-chip.component';
import type { SaleOrderListRow, SalesQuotationListRow } from '../../../sales/models/sales.models';
import { SaleOrderService, SalesQuotationService } from '../../../sales/services/sales.service';

/**
 * Real-data-only backward link from an Opportunity to the Quotations and
 * Sale Orders raised against it — `quotations.opportunityId` and
 * `sale_orders.sourceOpportunityId` are populated when either document is
 * created with this opportunity as its source; this tab is the first place
 * that surfaces the link, rather than leaving it queryable only via the API.
 */
@Component({
  selector: 'app-linked-sales-tab',
  imports: [DatePipe, RouterLink, MatIconModule, MatProgressSpinnerModule, StatusChipComponent],
  templateUrl: './linked-sales-tab.component.html',
})
export class LinkedSalesTabComponent implements OnChanges {
  @Input() opportunityId!: string;

  private readonly quotationService = inject(SalesQuotationService);
  private readonly orderService = inject(SaleOrderService);

  protected readonly loading = signal(false);
  protected readonly quotations = signal<SalesQuotationListRow[]>([]);
  protected readonly orders = signal<SaleOrderListRow[]>([]);

  ngOnChanges(): void {
    if (this.opportunityId) this.load();
  }

  private load(): void {
    this.loading.set(true);
    forkJoin({
      quotations: this.quotationService.list({ opportunityId: this.opportunityId, pageSize: 50 }),
      orders: this.orderService.list({ sourceOpportunityId: this.opportunityId, pageSize: 50 }),
    }).subscribe(({ quotations, orders }) => {
      this.loading.set(false);
      if (quotations.success) this.quotations.set(quotations.data.items);
      if (orders.success) this.orders.set(orders.data.items);
    });
  }
}
