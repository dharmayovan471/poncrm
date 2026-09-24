import { z } from 'zod';

export const reportQuerySchema = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  supplierId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  productCategoryId: z.string().uuid().optional(),
  status: z.string().max(40).optional(),
  search: z.string().max(255).optional(),

  // CRM filters. Ids are validated as uuids so a malformed one is rejected
  // before it reaches a query rather than silently matching nothing.
  assignedTo: z.string().uuid().optional(),
  leadStatusId: z.string().uuid().optional(),
  leadStageId: z.string().uuid().optional(),
  leadSourceId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  behaviour: z.enum(['OPEN', 'QUALIFIED', 'CONVERTED', 'LOST', 'UNQUALIFIED']).optional(),

  // Sales filters.
  salesTeamId: z.string().uuid().optional(),

  // Marketing filters.
  campaignId: z.string().uuid().optional(),
  channelId: z.string().uuid().optional(),
  campaignTypeId: z.string().uuid().optional(),
  consentChannel: z.enum(['EMAIL', 'SMS', 'WHATSAPP', 'PHONE', 'POST']).optional(),
  /** Slow/dead-stock reports take a configurable no-movement window. */
  days: z.coerce.number().int().positive().max(3650).optional(),
  // HRMS and Payroll filters.
  employeeId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
  payrollRunId: z.string().uuid().optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),

  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

/** Export reuses the same filters; paging is replaced by a hard row cap. */
export const reportExportQuerySchema = reportQuerySchema.omit({ page: true, pageSize: true }).extend({
  format: z.enum(['csv']).default('csv'),
});
export type ReportExportQuery = z.infer<typeof reportExportQuerySchema>;
