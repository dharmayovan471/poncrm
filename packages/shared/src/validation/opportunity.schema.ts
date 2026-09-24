import { z } from 'zod';
import { CUSTOMER_CATEGORIES } from './crm-master.schema';
import { gstNumber, panNumber, postalCode } from './customer.schema';

/** A division implies its customer — the same rule Lead's schema enforces. */
function divisionImpliesCustomer(v: { customerId?: string; divisionId?: string }) {
  return !v.divisionId || Boolean(v.customerId);
}

const opportunityFields = z.object({
  opportunityName: z.string().min(1, 'Opportunity name is required').max(255),
  /**
   * Blank lets the tenant's number series assign one; a supplied value must
   * be unique per tenant, enforced atomically by the DB's own unique index
   * (see `conflictFromOpportunityNumberViolation` in `opportunity.service.ts`)
   * since a shape check alone cannot close a race between two concurrent
   * manual entries. Editable on update too (unlike before) — blank there
   * means "leave the existing number alone", not "clear it".
   */
  opportunityNumber: z.string().trim().max(30).optional(),

  leadId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  /**
   * Same field, same values as `leads.customerCategory` — see
   * `CUSTOMER_CATEGORIES`. Required on create (empty string preprocessed to
   * `undefined` for a clean "required" message, same trick as Lead's own
   * schema); optional on update since `updateOpportunitySchema` makes every
   * field optional generically. Carried across automatically when a lead
   * converts — `convertLeadToOpportunity` falls back to `NEW_CUSTOMER` for
   * the rare lead that predates this field and so has no value to carry.
   */
  customerCategory: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(CUSTOMER_CATEGORIES, { error: 'Customer Type is required' }),
  ),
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

  /*
   * The Lead's own field set. Every one of these is carried across when a lead
   * is converted, and every one is offered when a deal is raised directly, so
   * the two routes into the pipeline capture identical information.
   */
  companyName: z.string().max(255).optional(),
  contactPerson: z.string().max(150).optional(),
  email: z.string().max(255).email('Enter a valid email').optional().or(z.literal('')),
  mobile: z.string().max(20).optional(),
  alternateMobile: z.string().max(20).optional(),

  industryId: z.string().uuid().optional(),
  temperatureId: z.string().uuid().optional(),
  campaignId: z.string().uuid().optional(),
  productInterest: z.string().max(255).optional(),

  addressLine1: z.string().max(255).optional(),
  city: z.string().max(100).optional(),
  district: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  postalCode,
  countryId: z.string().uuid().optional(),
  stateId: z.string().uuid().optional(),
  districtId: z.string().uuid().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  formattedAddress: z.string().max(1000).optional(),
  placeId: z.string().max(255).optional(),

  gstNumber,
  panNumber,
  qualificationNotes: z.string().max(2000).optional(),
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
  .omit({ leadId: true, stageId: true })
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

/**
 * Re-opening a closed enquiry for the SAME customer — a repeat or follow-on
 * requirement against a deal already won or lost. The deal keeps its number,
 * requirement lines, follow-ups, stage history and every Sale Order already
 * raised against it; only its current position in the pipeline changes.
 */
export const reopenOpportunitySchema = z.object({
  /** Omitted means the tenant's default (first) stage. */
  stageId: z.string().uuid().optional(),
  reason: z.string().min(1, 'A reason for re-opening is required').max(500),
  /** The revised value of the continuing deal; omitted keeps the existing figure. */
  expectedValue: z.number().min(0, 'Expected value cannot be negative').optional(),
  expectedClosingDate: z.string().optional(),
});
export type ReopenOpportunityInput = z.infer<typeof reopenOpportunitySchema>;

/**
 * Copying an enquiry's requirements to a DIFFERENT customer. The source deal
 * is never modified — this only ever creates a new one, linked back by
 * `copiedFromOpportunityId`.
 */
export const copyOpportunitySchema = z.object({
  customerId: z.string().uuid('Select the customer to copy this enquiry to'),
  divisionId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  /** Omitted reuses the source deal's name. */
  opportunityName: z.string().min(1).max(255).optional(),
  expectedClosingDate: z.string().optional(),
  assignedTo: z.string().uuid().optional(),
  /** Carry the answered requirement questionnaires across too. */
  copyAnswers: z.boolean().default(true),
});
export type CopyOpportunityInput = z.infer<typeof copyOpportunitySchema>;

export const opportunityListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  stageId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  assignedTo: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  /** The shared new/ex/repeat classification — see `CUSTOMER_CATEGORIES`. */
  customerCategory: z.enum(CUSTOMER_CATEGORIES).optional(),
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
