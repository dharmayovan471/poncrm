import { index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { contacts, customerDivisions, customers } from './crm-customers.schema';
import { opportunities } from './opportunities.schema';
import { approvalDecisionEnum } from './purchase-orders.schema';
import { quotations } from './sales.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

// ---------------------------------------------------------------------------
// Quotation revisions
//
// `quotations` (sales.schema.ts) stays the CURRENT/live row — every existing
// reader (list, detail, convert-to-order, dashboards) keeps working against it
// unchanged. This table is the immutable history alongside it, one row per
// revision, snapshot-based rather than diff-based for the same reason
// purchase_order_amendments is: a diff cannot reconstruct "show me Rev 02"
// years later if any earlier diff is incomplete or a field was added since:
// the snapshot can always answer it standalone.
// ---------------------------------------------------------------------------

export const quotationRevisionStatusEnum = pgEnum('quotation_revision_status', ['ACTIVE', 'SUPERSEDED']);

export const quotationRevisions = pgTable(
  'quotation_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotations.id, { onDelete: 'cascade' }),
    /** 0 for the quotation as first created; every edit after it leaves DRAFT increments this. */
    revisionNumber: integer('revision_number').notNull(),
    /** Why this revision was cut — "Price negotiation", "Quantity change". Required so the history reads like the spec's example table, not a blank trail. */
    reason: varchar('reason', { length: 255 }).notNull(),

    /** The quotation header and its full line-item array exactly as they stood after this revision was applied. */
    snapshot: jsonb('snapshot').notNull(),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).notNull(),

    /** Only the latest revision is ACTIVE; every earlier one flips to SUPERSEDED the moment a new one is cut. */
    status: quotationRevisionStatusEnum('status').default('ACTIVE').notNull(),

    /** Set when this revision was produced by an accepted negotiation, so the final revision is traceable to the negotiation that produced it (spec §8/§9). */
    negotiationId: uuid('negotiation_id'),

    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('quotation_revisions_tenant_id_idx').on(table.tenantId),
    index('quotation_revisions_quotation_idx').on(table.quotationId),
    uniqueIndex('quotation_revisions_quotation_number_idx').on(table.quotationId, table.revisionNumber),
  ],
);

// ---------------------------------------------------------------------------
// Negotiation
//
// Deliberately its own structured entity per spec §5 ("Negotiation should not
// be a simple text field") rather than a remarks column on the quotation.
// ---------------------------------------------------------------------------

export const negotiationStatusEnum = pgEnum('negotiation_status', [
  'OPEN',
  'UNDER_DISCUSSION',
  'CUSTOMER_COUNTER_OFFER',
  'INTERNAL_REVIEW',
  'APPROVED',
  'ACCEPTED',
  'REJECTED',
  'CLOSED',
]);

export const quotationNegotiations = pgTable(
  'quotation_negotiations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    negotiationNumber: varchar('negotiation_number', { length: 30 }).notNull(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotations.id, { onDelete: 'cascade' }),
    /** The revision on the table when this negotiation opened — not necessarily the one it closes on, since a revision can be cut mid-negotiation. */
    quotationRevisionId: uuid('quotation_revision_id').references(() => quotationRevisions.id),

    negotiationDate: timestamp('negotiation_date', { withTimezone: true }).defaultNow().notNull(),
    negotiatedBy: uuid('negotiated_by')
      .notNull()
      .references(() => users.id),
    customerContactId: uuid('customer_contact_id').references(() => contacts.id),
    /** Free text, not an enum — "Price", "Payment terms", "Delivery + price" all appear in practice and a fixed list would only ever be worked around. */
    negotiationType: varchar('negotiation_type', { length: 100 }),

    customerRequest: text('customer_request'),
    currentOffer: numeric('current_offer', { precision: 14, scale: 2 }).notNull(),
    customerExpectedPrice: numeric('customer_expected_price', { precision: 14, scale: 2 }),
    proposedPrice: numeric('proposed_price', { precision: 14, scale: 2 }),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }),

    commercialTerms: text('commercial_terms'),
    paymentTerms: text('payment_terms'),
    deliveryTerms: text('delivery_terms'),
    validUntil: timestamp('valid_until', { withTimezone: true }),
    remarks: text('remarks'),

    status: negotiationStatusEnum('status').default('OPEN').notNull(),
    nextFollowUpAt: timestamp('next_follow_up_at', { withTimezone: true }),

    /** How many approval levels the requested discount needs, resolved from approval_workflow_rules at submit time — mirrors sale_orders.requiredApprovalLevels. 0 means no approval configured/needed. */
    requiredApprovalLevels: integer('required_approval_levels').default(0).notNull(),
    currentApprovalLevel: integer('current_approval_level').default(0).notNull(),

    /** Set once an ACCEPTED negotiation has produced its final quotation revision, closing the loop described in spec §8. */
    resultingRevisionId: uuid('resulting_revision_id'),
    closedAt: timestamp('closed_at', { withTimezone: true }),

    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('quotation_negotiations_tenant_id_idx').on(table.tenantId),
    index('quotation_negotiations_quotation_idx').on(table.quotationId),
    index('quotation_negotiations_tenant_status_idx').on(table.tenantId, table.status),
    uniqueIndex('quotation_negotiations_tenant_number_idx').on(table.tenantId, table.negotiationNumber),
  ],
);

export const negotiationEventTypeEnum = pgEnum('negotiation_event_type', [
  'CREATED',
  'CUSTOMER_REQUEST',
  'COUNTER_OFFER',
  'CUSTOMER_COUNTER',
  'APPROVAL_REQUESTED',
  'APPROVAL_DECISION',
  'ACCEPTED',
  'REJECTED',
  'CLOSED',
  'NOTE',
]);

/** Append-only timeline — spec §6's "every negotiation action must be auditable", rendered directly as the negotiation history list. */
export const quotationNegotiationEvents = pgTable(
  'quotation_negotiation_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    negotiationId: uuid('negotiation_id')
      .notNull()
      .references(() => quotationNegotiations.id, { onDelete: 'cascade' }),
    eventType: negotiationEventTypeEnum('event_type').notNull(),
    /** The commercial figure this event carries, when it carries one — a counter-offer's amount, an accepted price. Null for pure status/note events. */
    amount: numeric('amount', { precision: 14, scale: 2 }),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('quotation_negotiation_events_tenant_id_idx').on(table.tenantId),
    index('quotation_negotiation_events_negotiation_idx').on(table.negotiationId),
  ],
);

/** Append-only approval decision trail — structural mirror of sale_order_approvals, one row per approver action. */
export const quotationNegotiationApprovals = pgTable(
  'quotation_negotiation_approvals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    negotiationId: uuid('negotiation_id')
      .notNull()
      .references(() => quotationNegotiations.id, { onDelete: 'cascade' }),
    approvalLevel: integer('approval_level').notNull(),
    approverId: uuid('approver_id')
      .notNull()
      .references(() => users.id),
    decision: approvalDecisionEnum('decision').notNull(),
    comments: text('comments'),
    decidedAt: timestamp('decided_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('quotation_negotiation_approvals_tenant_id_idx').on(table.tenantId),
    index('quotation_negotiation_approvals_negotiation_idx').on(table.negotiationId),
  ],
);

// ---------------------------------------------------------------------------
// Proposal
//
// Lives inside Opportunity 360 (spec §10), version-controlled the same way
// quotations are — `proposals` is the current/live row, `proposal_versions`
// the immutable snapshot history.
// ---------------------------------------------------------------------------

export const proposalStatusEnum = pgEnum('proposal_status', [
  'DRAFT',
  'PREPARED',
  'INTERNAL_REVIEW',
  'SUBMITTED',
  'CUSTOMER_REVIEW',
  'NEGOTIATION',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'CONVERTED',
]);

export const proposals = pgTable(
  'proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    proposalNumber: varchar('proposal_number', { length: 30 }).notNull(),
    opportunityId: uuid('opportunity_id')
      .notNull()
      .references(() => opportunities.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    divisionId: uuid('division_id').references(() => customerDivisions.id),
    contactId: uuid('contact_id').references(() => contacts.id),

    proposalDate: timestamp('proposal_date', { withTimezone: true }).defaultNow().notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }),
    preparedBy: uuid('prepared_by')
      .notNull()
      .references(() => users.id),

    executiveSummary: text('executive_summary'),
    customerRequirement: text('customer_requirement'),
    solutionDescription: text('solution_description'),
    scopeOfWork: text('scope_of_work'),
    deliverables: text('deliverables'),
    implementationPlan: text('implementation_plan'),
    commercialSummary: text('commercial_summary'),
    termsConditions: text('terms_conditions'),

    status: proposalStatusEnum('status').default('DRAFT').notNull(),
    /**
     * When the proposal reached SUBMITTED and ACCEPTED. Stamped on the
     * transition rather than inferred from `updatedAt`, which any later edit
     * would move — the commercial reports quote these as the dates the
     * customer was actually approached and actually agreed.
     */
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    /** The version currently ACTIVE — denormalised onto the head row so the list screen needs no join to show it. */
    currentVersion: integer('current_version').default(1).notNull(),
    /** Plain uuid, matching this codebase's existing provenance-link convention (sale_orders.sourceQuotationId) — set once this proposal leads to a quotation. */
    convertedToQuotationId: uuid('converted_to_quotation_id'),

    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('proposals_tenant_id_idx').on(table.tenantId),
    index('proposals_opportunity_idx').on(table.opportunityId),
    index('proposals_tenant_status_idx').on(table.tenantId, table.status),
    uniqueIndex('proposals_tenant_number_idx').on(table.tenantId, table.proposalNumber),
  ],
);

export const proposalVersionStatusEnum = pgEnum('proposal_version_status', ['ACTIVE', 'SUPERSEDED']);

export const proposalVersions = pgTable(
  'proposal_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    proposalId: uuid('proposal_id')
      .notNull()
      .references(() => proposals.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    reason: varchar('reason', { length: 255 }),
    /** Every text/commercial field of the proposal exactly as it stood at this version. */
    snapshot: jsonb('snapshot').notNull(),
    status: proposalVersionStatusEnum('status').default('ACTIVE').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('proposal_versions_tenant_id_idx').on(table.tenantId),
    index('proposal_versions_proposal_idx').on(table.proposalId),
    uniqueIndex('proposal_versions_proposal_number_idx').on(table.proposalId, table.versionNumber),
  ],
);
