export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_TEMPERATURES = ['HOT', 'WARM', 'COLD'] as const;
export type LeadTemperature = (typeof LEAD_TEMPERATURES)[number];

/** Fixed, not tenant-customisable — unlike Status/Temperature there is no per-tenant master for this. */
export const LEAD_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type LeadPriority = (typeof LEAD_PRIORITIES)[number];

export const ACTIVITY_TYPES = ['CALL', 'MEETING', 'EMAIL', 'TASK'] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const FOLLOWUP_STATUSES = ['PENDING', 'COMPLETED', 'RESCHEDULED', 'CANCELLED'] as const;
export type FollowUpStatus = (typeof FOLLOWUP_STATUSES)[number];

/**
 * CALL/EMAIL/VISIT were the original three; the rest were added once the
 * full spec list was known. VISIT is kept (not replaced by SITE_VISIT) so
 * existing rows created under the original enum stay valid — Postgres enum
 * values are additive-only without a data migration.
 */
export const FOLLOWUP_TYPES = [
  'CALL', 'EMAIL', 'VISIT',
  'MEETING', 'WHATSAPP', 'DEMO', 'SITE_VISIT',
  'TECHNICAL_DISCUSSION', 'COMMERCIAL_DISCUSSION', 'PROPOSAL', 'FOLLOW_UP', 'OTHER',
] as const;
export type FollowUpType = (typeof FOLLOWUP_TYPES)[number];

/** Free-text suggestions, not a DB enum — Campaign Management can add real source records later without a migration. */
export const LEAD_SOURCES = [
  'Website',
  'Referral',
  'Cold Call',
  'Walk-in',
  'Campaign',
  'Advertisement',
  'Social Media',
  'Other',
] as const;
