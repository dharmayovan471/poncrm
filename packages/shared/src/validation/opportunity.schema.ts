import { z } from 'zod';

/** A division implies its customer — the same rule Lead's schema enforces. */
function divisionImpliesCustomer(v: { customerId?: string; divisionId?: string }) {
  return !v.divisionId || Boolean(v.customerId);
}

const opportunityFields = z.object({
  opportunityName: z.string().min(1, 'Opportunity name is required').max(255),
  /** Blank lets the tenant's number series assign one. */
  opportunityNumber: z.string().max(30).optional(),

  leadId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),

  /** Omitted means the tenant's default stage. */
  stageId: z.string().uuid().optional(),
  /** Omitted means the stage's own probability. */
  probabilityPercent: z.number().min(0).max(100, 'Probability cannot exceed 100%').optional(),

  expectedValue: z.number().min(0, 'Expected value cannot be negative').default(0),
  expectedClosingDate: z.string().optional(),

  assignedTo: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  sourceId: z.string().uuid().optional(),
  remarks: z.string().max(2000).optional(),
});

export const createOpportunitySchema = opportunityFields.refine(divisionImpliesCustomer, {
  message: 'Select a customer for this division',
  path: ['customerId'],
});
export type CreateOpportunityInput = z.infer<typeof createOpportunitySchema>;

/**
 * The stage is deliberately not editable here — moving a deal has to go
 * through the move endpoint so the movement is recorded in the history.
 */
export const updateOpportunitySchema = opportunityFields
  .omit({ opportunityNumber: true, leadId: true, stageId: true })
  .partial()
  .refine(divisionImpliesCustomer, { message: 'Select a customer for this division', path: ['customerId'] });
export type UpdateOpportunityInput = z.infer<typeof updateOpportunitySchema>;

export const moveOpportunityStageSchema = z.object({
  stageId: z.string().uuid('Select a stage'),
  /** Overrides the stage's default probability for this deal. */
  probabilityPercent: z.number().min(0).max(100).optional(),
  comments: z.string().max(2000).optional(),
  /** Required when moving into a LOST stage. */
  lostReasonId: z.string().uuid().optional(),
  /** The value actually closed; defaults to the expected value on a win. */
  closedValue: z.number().min(0).optional(),
});
export type MoveOpportunityStageInput = z.infer<typeof moveOpportunityStageSchema>;

export const opportunityListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  stageId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  assignedTo: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  /** Filter by what the stage means rather than which row it is. */
  behaviour: z.enum(['OPEN', 'QUALIFIED', 'CONVERTED', 'LOST', 'UNQUALIFIED']).optional(),
  /** Everything not yet won or lost. */
  openOnly: z.coerce.boolean().optional(),
  closingFrom: z.string().optional(),
  closingTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(20),
  sortBy: z.enum(['opportunityName', 'expectedValue', 'expectedClosingDate', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type OpportunityListQuery = z.infer<typeof opportunityListQuerySchema>;

/** Filters shared by the board and the metrics, so both show the same slice. */
export const pipelineQuerySchema = z.object({
  assignedTo: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  closingFrom: z.string().optional(),
  closingTo: z.string().optional(),
  /** Cards per column; the board is not a place to render 5,000 rows. */
  limitPerStage: z.coerce.number().int().positive().max(200).default(50),
});
export type PipelineQuery = z.infer<typeof pipelineQuerySchema>;

/** Promoting a qualified lead into the pipeline. */
export const convertLeadToOpportunitySchema = z.object({
  opportunityName: z.string().max(255).optional(),
  stageId: z.string().uuid().optional(),
  expectedValue: z.number().min(0).optional(),
  expectedClosingDate: z.string().optional(),
});
export type ConvertLeadToOpportunityInput = z.infer<typeof convertLeadToOpportunitySchema>;
