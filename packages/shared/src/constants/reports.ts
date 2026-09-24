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
  // Sales
  'salesTeamId',
  // Marketing
  'campaignId',
  'channelId',
  'campaignTypeId',
  'consentChannel',
  // HRMS and Payroll. A payroll statement is addressed by its run, or by the
  // year and month when somebody is asking for a period rather than a document.
  'employeeId',
  'departmentId',
  'branchId',
  'leaveTypeId',
  'payrollRunId',
  'year',
  'month',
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

/**
 * PAYROLL covers the statutory statements and the salary register — kept apart
 * from HRMS because they are read by different people for different reasons,
 * and because a payroll statement is always about a period that has closed.
 *
 * COMMERCIAL covers the proposal/quotation-revision/negotiation reports —
 * kept apart from SALES because they answer a different question: SALES
 * reports what was sold, COMMERCIAL reports how the price was arrived at.
 */
export const REPORT_GROUPS = ['CRM', 'MARKETING', 'SALES', 'COMMERCIAL', 'PURCHASE', 'INVENTORY', 'HRMS', 'PAYROLL'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];
