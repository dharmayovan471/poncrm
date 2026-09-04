import { z } from 'zod';

export const CONSENT_CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP', 'PHONE', 'POST'] as const;
export type ConsentChannel = (typeof CONSENT_CHANNELS)[number];

export const CONSENT_STATUSES = ['OPTED_IN', 'OPTED_OUT'] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

export const CONSENT_SOURCES = ['SIGNUP', 'IMPORT', 'CAMPAIGN_LINK', 'MANUAL', 'REQUEST', 'BOUNCE'] as const;
export type ConsentSource = (typeof CONSENT_SOURCES)[number];

export const SEGMENT_SUBJECTS = ['LEADS', 'CONTACTS'] as const;
export type SegmentSubject = (typeof SEGMENT_SUBJECTS)[number];

const uuidList = z.array(z.string().uuid()).max(50).optional();

/**
 * Lead filters. Every list is an OR within itself and an AND across fields —
 * "hot or warm leads, in the South, from a referral" is the shape people mean
 * when they describe a segment out loud.
 */
export const leadCriteriaSchema = z.object({
  leadStatusIds: uuidList,
  leadStageIds: uuidList,
  leadSourceIds: uuidList,
  leadTemperatureIds: uuidList,
  industryIds: uuidList,
  territoryIds: uuidList,
  salesTeamIds: uuidList,
  assignedTo: uuidList,

  createdFrom: z.string().optional(),
  createdTo: z.string().optional(),
  minExpectedValue: z.number().min(0).optional(),
  maxExpectedValue: z.number().min(0).optional(),

  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),

  /** Reachability, so a segment for an SMS campaign can demand a mobile number. */
  hasEmail: z.boolean().optional(),
  hasMobile: z.boolean().optional(),
}).strict();
export type LeadCriteria = z.infer<typeof leadCriteriaSchema>;

export const contactCriteriaSchema = z.object({
  customerTypeIds: uuidList,
  industryIds: uuidList,
  territoryIds: uuidList,
  customerIds: uuidList,

  isPrimary: z.boolean().optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),

  hasEmail: z.boolean().optional(),
  hasMobile: z.boolean().optional(),
}).strict();
export type ContactCriteria = z.infer<typeof contactCriteriaSchema>;

/** The stored criteria blob. Which half applies is decided by `subjectType`. */
export const segmentCriteriaSchema = z.union([leadCriteriaSchema, contactCriteriaSchema]);

const segmentCode = z
  .string()
  .min(1, 'Code is required')
  .max(30, 'Code cannot exceed 30 characters')
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, hyphens and underscores only')
  .transform((value) => value.toUpperCase());

export const createSegmentSchema = z
  .object({
    code: segmentCode,
    name: z.string().min(1, 'Name is required').max(150),
    description: z.string().max(500).optional(),
    subjectType: z.enum(SEGMENT_SUBJECTS).default('LEADS'),
    criteria: z.record(z.string(), z.unknown()).default({}),
    isActive: z.boolean().default(true),
  })
  .refine(
    (v) => {
      const schema = v.subjectType === 'LEADS' ? leadCriteriaSchema : contactCriteriaSchema;
      return schema.safeParse(v.criteria).success;
    },
    { message: 'Those filters do not apply to the chosen subject', path: ['criteria'] },
  )
  .refine(
    (v) => {
      // An unfiltered segment is every lead in the tenant. That is almost never
      // what someone means, and it is an expensive mistake to make by accident.
      const filled = Object.values(v.criteria).filter(
        (value) => value !== undefined && value !== null && value !== '' && (!Array.isArray(value) || value.length > 0),
      );
      return filled.length > 0;
    },
    { message: 'A segment needs at least one filter', path: ['criteria'] },
  );
export type CreateSegmentInput = z.infer<typeof createSegmentSchema>;

export const updateSegmentSchema = z.object({
  name: z.string().min(1).max(150).optional(),
  description: z.string().max(500).optional(),
  criteria: z.record(z.string(), z.unknown()).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateSegmentInput = z.infer<typeof updateSegmentSchema>;

export const segmentListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  subjectType: z.enum(SEGMENT_SUBJECTS).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
export type SegmentListQuery = z.infer<typeof segmentListQuerySchema>;

/** Previewing asks "who would this reach, and how many have opted out?" */
export const segmentPreviewQuerySchema = z.object({
  channel: z.enum(CONSENT_CHANNELS).optional(),
  sampleSize: z.coerce.number().int().min(0).max(50).default(10),
});
export type SegmentPreviewQuery = z.infer<typeof segmentPreviewQuerySchema>;

/** Copying a segment's current members into a campaign's audience. */
export const applySegmentSchema = z.object({
  segmentId: z.string().uuid(),
  /**
   * Opt-outs are excluded by default and can only be included deliberately,
   * which is the safe direction for a default to fail in.
   */
  includeOptedOut: z.boolean().default(false),
  limit: z.number().int().positive().max(1000).default(1000),
});
export type ApplySegmentInput = z.infer<typeof applySegmentSchema>;

export const recordConsentSchema = z
  .object({
    leadId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
    channel: z.enum(CONSENT_CHANNELS),
    status: z.enum(CONSENT_STATUSES),
    source: z.enum(CONSENT_SOURCES).default('MANUAL'),
    reason: z.string().max(500).optional(),
  })
  .refine((v) => (v.leadId ? 1 : 0) + (v.contactId ? 1 : 0) === 1, {
    message: 'Record consent against exactly one lead or contact',
    path: ['leadId'],
  });
export type RecordConsentInput = z.infer<typeof recordConsentSchema>;

export const consentListQuerySchema = z
  .object({
    leadId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
    channel: z.enum(CONSENT_CHANNELS).optional(),
  })
  .refine((v) => !!v.leadId || !!v.contactId, {
    message: 'Ask for one subject at a time',
    path: ['leadId'],
  });
export type ConsentListQuery = z.infer<typeof consentListQuerySchema>;
