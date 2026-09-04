/**
 * Default CRM master rows seeded per tenant.
 *
 * `behaviour` is what the application reads — a tenant may rename "Converted"
 * to "Closed Won", but the conversion flow and every pipeline report key off
 * the behaviour, never the label. `code` is the stable handle the lead
 * migration matches existing enum values against.
 */

export interface CrmDefaultRow {
  /** Only marketing channels carry this — the consent channel the row maps onto. */
  consentChannel?: 'EMAIL' | 'SMS' | 'WHATSAPP' | 'PHONE' | 'POST';
  code: string;
  name: string;
  description?: string;
  sortOrder: number;
  behaviour?: 'OPEN' | 'QUALIFIED' | 'CONVERTED' | 'LOST' | 'UNQUALIFIED';
  probabilityPercent?: string;
  colour?: string;
  isDefault?: boolean;
}

export const CRM_DEFAULT_LEAD_SOURCES: CrmDefaultRow[] = [
  { code: 'WEBSITE', name: 'Website', sortOrder: 10 },
  { code: 'REFERRAL', name: 'Referral', sortOrder: 20 },
  { code: 'GOOGLE', name: 'Google', sortOrder: 30 },
  { code: 'FACEBOOK', name: 'Facebook', sortOrder: 40 },
  { code: 'INSTAGRAM', name: 'Instagram', sortOrder: 50 },
  { code: 'EXHIBITION', name: 'Exhibition', sortOrder: 60 },
  { code: 'COLD_CALL', name: 'Cold Call', sortOrder: 70 },
  { code: 'EMAIL', name: 'Email', sortOrder: 80 },
  { code: 'CAMPAIGN', name: 'Campaign', sortOrder: 90 },
  { code: 'OTHER', name: 'Other', sortOrder: 100 },
];

export const CRM_DEFAULT_LEAD_STATUSES: CrmDefaultRow[] = [
  { code: 'NEW', name: 'New', behaviour: 'OPEN', colour: '#3B82F6', sortOrder: 10, isDefault: true },
  { code: 'CONTACTED', name: 'Contacted', behaviour: 'OPEN', colour: '#F59E0B', sortOrder: 20 },
  { code: 'QUALIFIED', name: 'Qualified', behaviour: 'QUALIFIED', colour: '#8B5CF6', sortOrder: 30 },
  { code: 'UNQUALIFIED', name: 'Unqualified', behaviour: 'UNQUALIFIED', colour: '#6B7280', sortOrder: 40 },
  { code: 'CONVERTED', name: 'Converted', behaviour: 'CONVERTED', colour: '#10B981', sortOrder: 50 },
  { code: 'LOST', name: 'Lost', behaviour: 'LOST', colour: '#EF4444', sortOrder: 60 },
];

export const CRM_DEFAULT_LEAD_STAGES: CrmDefaultRow[] = [
  { code: 'NEW_LEAD', name: 'New Lead', behaviour: 'OPEN', probabilityPercent: '10.00', colour: '#3B82F6', sortOrder: 10, isDefault: true },
  { code: 'QUALIFICATION', name: 'Qualification', behaviour: 'OPEN', probabilityPercent: '25.00', colour: '#6366F1', sortOrder: 20 },
  { code: 'REQUIREMENT', name: 'Requirement Analysis', behaviour: 'OPEN', probabilityPercent: '40.00', colour: '#8B5CF6', sortOrder: 30 },
  { code: 'PROPOSAL', name: 'Proposal', behaviour: 'OPEN', probabilityPercent: '60.00', colour: '#A855F7', sortOrder: 40 },
  { code: 'NEGOTIATION', name: 'Negotiation', behaviour: 'OPEN', probabilityPercent: '80.00', colour: '#F59E0B', sortOrder: 50 },
  { code: 'CLOSED_WON', name: 'Closed Won', behaviour: 'CONVERTED', probabilityPercent: '100.00', colour: '#10B981', sortOrder: 60 },
  { code: 'CLOSED_LOST', name: 'Closed Lost', behaviour: 'LOST', probabilityPercent: '0.00', colour: '#EF4444', sortOrder: 70 },
];

export const CRM_DEFAULT_LEAD_TEMPERATURES: CrmDefaultRow[] = [
  { code: 'HOT', name: 'Hot', colour: '#EF4444', sortOrder: 10 },
  { code: 'WARM', name: 'Warm', colour: '#F59E0B', sortOrder: 20 },
  { code: 'COLD', name: 'Cold', colour: '#3B82F6', sortOrder: 30 },
];

export const CRM_DEFAULT_CUSTOMER_TYPES: CrmDefaultRow[] = [
  { code: 'INDIVIDUAL', name: 'Individual', sortOrder: 10 },
  { code: 'BUSINESS', name: 'Business', sortOrder: 20 },
  { code: 'CORPORATE', name: 'Corporate', sortOrder: 30 },
  { code: 'GOVERNMENT', name: 'Government', sortOrder: 40 },
  { code: 'DISTRIBUTOR', name: 'Distributor', sortOrder: 50 },
  { code: 'DEALER', name: 'Dealer', sortOrder: 60 },
  { code: 'OTHER', name: 'Other', sortOrder: 70 },
];

export const CRM_DEFAULT_INDUSTRIES: CrmDefaultRow[] = [
  { code: 'EDUCATION', name: 'Education', sortOrder: 10 },
  { code: 'MANUFACTURING', name: 'Manufacturing', sortOrder: 20 },
  { code: 'RETAIL', name: 'Retail', sortOrder: 30 },
  { code: 'HEALTHCARE', name: 'Healthcare', sortOrder: 40 },
  { code: 'IT', name: 'Information Technology', sortOrder: 50 },
  { code: 'FINANCE', name: 'Finance', sortOrder: 60 },
  { code: 'CONSTRUCTION', name: 'Construction', sortOrder: 70 },
  { code: 'OTHER', name: 'Other', sortOrder: 80 },
];

export const CRM_DEFAULT_ACTIVITY_TYPES: CrmDefaultRow[] = [
  { code: 'CALL', name: 'Call', sortOrder: 10 },
  { code: 'MEETING', name: 'Meeting', sortOrder: 20 },
  { code: 'EMAIL', name: 'Email', sortOrder: 30 },
  { code: 'DEMO', name: 'Demo', sortOrder: 40 },
  { code: 'SITE_VISIT', name: 'Site Visit', sortOrder: 50 },
  { code: 'FOLLOW_UP', name: 'Follow-up', sortOrder: 60 },
  { code: 'TASK', name: 'Task', sortOrder: 70 },
  { code: 'OTHER', name: 'Other', sortOrder: 80 },
];

export const CRM_DEFAULT_LOST_REASONS: CrmDefaultRow[] = [
  { code: 'PRICE', name: 'Price', sortOrder: 10 },
  { code: 'COMPETITOR', name: 'Competitor', sortOrder: 20 },
  { code: 'NO_REQUIREMENT', name: 'No Requirement', sortOrder: 30 },
  { code: 'BUDGET', name: 'Budget Issue', sortOrder: 40 },
  { code: 'TIMING', name: 'Timing', sortOrder: 50 },
  { code: 'NO_RESPONSE', name: 'Customer Not Responding', sortOrder: 60 },
  { code: 'OTHER', name: 'Other', sortOrder: 70 },
];

export const CRM_DEFAULT_PRODUCT_TYPES: CrmDefaultRow[] = [
  { code: 'SOFTWARE', name: 'Software', sortOrder: 10 },
  { code: 'HARDWARE', name: 'Hardware', sortOrder: 20 },
  { code: 'SERVICE', name: 'Service', sortOrder: 30 },
  { code: 'AMC', name: 'AMC', sortOrder: 40 },
  { code: 'SUBSCRIPTION', name: 'Subscription', sortOrder: 50 },
  { code: 'CUSTOM_DEV', name: 'Custom Development', sortOrder: 60 },
  { code: 'TRAINING', name: 'Training', sortOrder: 70 },
  { code: 'OTHER', name: 'Other', sortOrder: 80 },
];

export const MARKETING_DEFAULT_CAMPAIGN_TYPES: CrmDefaultRow[] = [
  { code: 'EMAIL', name: 'Email Campaign', sortOrder: 10 },
  { code: 'SMS', name: 'SMS Campaign', sortOrder: 20 },
  { code: 'WHATSAPP', name: 'WhatsApp Campaign', sortOrder: 30 },
  { code: 'TELECALLING', name: 'Telecalling', sortOrder: 40 },
  { code: 'DIGITAL_ADS', name: 'Digital Advertising', sortOrder: 50 },
  { code: 'EVENT', name: 'Event / Exhibition', sortOrder: 60 },
  { code: 'WEBINAR', name: 'Webinar', sortOrder: 70 },
  { code: 'PRINT', name: 'Print / Outdoor', sortOrder: 80 },
  { code: 'REFERRAL', name: 'Referral Programme', sortOrder: 90 },
  { code: 'OTHER', name: 'Other', sortOrder: 100 },
];

/**
 * The route a campaign reaches people by. Kept separate from the campaign type
 * because one type runs over several channels — an event campaign is promoted
 * by both email and SMS, and cost per channel is what the budget report needs.
 */
export const MARKETING_DEFAULT_CHANNELS: CrmDefaultRow[] = [
  { code: 'EMAIL', name: 'Email', sortOrder: 10, consentChannel: 'EMAIL' },
  { code: 'SMS', name: 'SMS', sortOrder: 20, consentChannel: 'SMS' },
  { code: 'WHATSAPP', name: 'WhatsApp', sortOrder: 30, consentChannel: 'WHATSAPP' },
  { code: 'PHONE', name: 'Phone', sortOrder: 40, consentChannel: 'PHONE' },
  // The rest reach an audience rather than a named person, so no consent
  // obligation attaches to them. Null here is a real answer, not a gap.
  { code: 'SOCIAL_MEDIA', name: 'Social Media', sortOrder: 50 },
  { code: 'SEARCH', name: 'Search Engine', sortOrder: 60 },
  { code: 'WEBSITE', name: 'Website', sortOrder: 70 },
  { code: 'OFFLINE', name: 'Offline', sortOrder: 80 },
  { code: 'PARTNER', name: 'Partner / Channel', sortOrder: 90 },
  { code: 'OTHER', name: 'Other', sortOrder: 100 },
];

/** Master type → its default rows. Territories and sales teams are tenant-specific by nature and are not seeded. */
export const CRM_DEFAULTS = {
  leadSources: CRM_DEFAULT_LEAD_SOURCES,
  leadStatuses: CRM_DEFAULT_LEAD_STATUSES,
  leadStages: CRM_DEFAULT_LEAD_STAGES,
  leadTemperatures: CRM_DEFAULT_LEAD_TEMPERATURES,
  customerTypes: CRM_DEFAULT_CUSTOMER_TYPES,
  industries: CRM_DEFAULT_INDUSTRIES,
  activityTypes: CRM_DEFAULT_ACTIVITY_TYPES,
  lostReasons: CRM_DEFAULT_LOST_REASONS,
  productTypes: CRM_DEFAULT_PRODUCT_TYPES,
  campaignTypes: MARKETING_DEFAULT_CAMPAIGN_TYPES,
  marketingChannels: MARKETING_DEFAULT_CHANNELS,
} as const;
