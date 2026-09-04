/** Filters a report can declare. The UI renders only the ones a report asks for. */
export const REPORT_FILTERS = [
  'dateFrom',
  'dateTo',
  'supplierId',
  'warehouseId',
  'productId',
  'productCategoryId',
  'status',
  'search',
  // CRM
  'assignedTo',
  'leadStatusId',
  'leadStageId',
  'leadSourceId',
  'territoryId',
  'customerId',
  'divisionId',
  'behaviour',
  // Marketing
  'campaignId',
  'channelId',
  'campaignTypeId',
  'consentChannel',
] as const;
export type ReportFilterKey = (typeof REPORT_FILTERS)[number];

/** How a column is formatted and whether it rolls into the totals row. */
export type ReportColumnType = 'text' | 'number' | 'money' | 'date' | 'status' | 'badge';

export interface ReportColumn {
  key: string;
  label: string;
  type?: ReportColumnType;
  /** Summed across every row matching the filters, not just the page. */
  total?: boolean;
  width?: string;
}

export interface ReportDefinition {
  id: string;
  name: string;
  group: ReportGroup;
  description: string;
  filters: ReportFilterKey[];
  columns: ReportColumn[];
  /** Shown under the title when a report needs its rule spelled out. */
  note?: string;
}

export const REPORT_GROUPS = ['CRM', 'MARKETING', 'PURCHASE', 'INVENTORY'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];
