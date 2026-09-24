import { z } from 'zod';

/**
 * What a status or stage means to the engine, regardless of what the tenant
 * named it. Business logic reads this, never the label.
 */
export const LEAD_BEHAVIOURS = ['OPEN', 'QUALIFIED', 'CONVERTED', 'LOST', 'UNQUALIFIED'] as const;
export type LeadBehaviour = (typeof LEAD_BEHAVIOURS)[number];

/**
 * The one shared "Customer Type" classification for both Leads and
 * Opportunities - NOT `customer-types` (the configurable master an actual
 * `customers` row's own type is drawn from). Fixed, not tenant-customisable,
 * and identical on both tables so dashboard counts never disagree.
 */
export const CUSTOMER_CATEGORIES = ['NEW_CUSTOMER', 'EX_CUSTOMER', 'REPEAT_LEAD'] as const;
export type CustomerCategory = (typeof CUSTOMER_CATEGORIES)[number];

/** The CRM masters that share the plain code/name/description/active shape. */
export const CRM_MASTER_TYPES = [
  'lead-sources',
  'lead-statuses',
  'lead-stages',
  'lead-temperatures',
  'customer-types',
  'industries',
  'customer-origins',
  'customer-sectors',
  'activity-types',
  'lost-reasons',
  'product-types',
  'territories',
  'sales-teams',
  'campaign-types',
  'marketing-channels',
] as const;
export type CrmMasterType = (typeof CRM_MASTER_TYPES)[number];

const masterCode = z
  .string()
  .min(1, 'Code is required')
  .max(30, 'Code cannot exceed 30 characters')
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, hyphens and underscores only')
  .transform((value) => value.toUpperCase());

/** `#RRGGBB`, or a bare token the design system understands. */
const colour = z
  .string()
  .max(20)
  .regex(/^(#[0-9A-Fa-f]{6}|[a-z-]+)$/, 'Use a hex colour like #FF6B81')
  .optional();

export const createCrmMasterSchema = z.object({
  code: masterCode,
  name: z.string().min(1, 'Name is required').max(150),
  description: z.string().max(500).optional(),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),

  // Only meaningful on some masters; the service drops what does not apply
  // rather than storing a column the table has no use for.
  colour,
  behaviour: z.enum(LEAD_BEHAVIOURS).optional(),
  isDefault: z.boolean().optional(),
  probabilityPercent: z
    .number()
    .min(0, 'Probability cannot be negative')
    .max(100, 'Probability cannot exceed 100%')
    .optional(),
  region: z.string().max(100).optional(),
  managerId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
});
export type CreateCrmMasterInput = z.infer<typeof createCrmMasterSchema>;

export const updateCrmMasterSchema = createCrmMasterSchema.partial();
export type UpdateCrmMasterInput = z.infer<typeof updateCrmMasterSchema>;

export const crmMasterListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  behaviour: z.enum(LEAD_BEHAVIOURS).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
  sortBy: z.enum(['sortOrder', 'code', 'name', 'createdAt']).default('sortOrder'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});
export type CrmMasterListQuery = z.infer<typeof crmMasterListQuerySchema>;

/** Reordering a whole list in one call — dragging one row shifts the rest. */
export const reorderCrmMasterSchema = z.object({
  items: z.array(z.object({ id: z.string().uuid(), sortOrder: z.number().int().min(0).max(9999) })).min(1),
});
export type ReorderCrmMasterInput = z.infer<typeof reorderCrmMasterSchema>;

export const setTeamMembersSchema = z.object({
  userIds: z.array(z.string().uuid()).max(200),
  leadUserId: z.string().uuid().optional(),
});
export type SetTeamMembersInput = z.infer<typeof setTeamMembersSchema>;
