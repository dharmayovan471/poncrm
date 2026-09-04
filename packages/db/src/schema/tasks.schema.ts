import { date, index, pgEnum, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { customers } from './crm-customers.schema';
import { leads } from './leads.schema';
import { opportunities } from './opportunities.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const taskPriorityEnum = pgEnum('task_priority', ['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
export const taskStatusEnum = pgEnum('task_status', ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);

/**
 * A general-purpose task, distinct from `lead_follow_ups`.
 *
 * A follow-up is always about exactly one lead, on a schedule the pipeline
 * cares about. A task is broader — "call the auditor", "prepare the board
 * deck" — and only *optionally* points at one CRM record. The three link
 * columns are nullable FKs rather than a single polymorphic (type, id) pair
 * like `notifications` uses, because a task is something a user creates and
 * edits directly: a real foreign key means an invalid id is rejected by the
 * database itself, where a polymorphic string+uuid pair would only ever be
 * checked by whichever code path remembered to check it.
 */
export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),

    dueDate: date('due_date').notNull(),
    dueTime: varchar('due_time', { length: 5 }),

    priority: taskPriorityEnum('priority').default('MEDIUM').notNull(),
    status: taskStatusEnum('status').default('PENDING').notNull(),

    // At most one is set — enforced in the Zod schema and the service, the
    // same way `recordConsentSchema` enforces "exactly one of lead/contact"
    // elsewhere in this codebase, rather than as a DB constraint.
    leadId: uuid('lead_id').references(() => leads.id),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id),
    customerId: uuid('customer_id').references(() => customers.id),

    assignedTo: uuid('assigned_to').references(() => users.id),

    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledReason: varchar('cancelled_reason', { length: 255 }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('tasks_tenant_id_idx').on(table.tenantId),
    // The two shapes every list screen actually queries: "what's due" and
    // "what's assigned to me".
    index('tasks_tenant_due_idx').on(table.tenantId, table.dueDate, table.status),
    index('tasks_tenant_assigned_idx').on(table.tenantId, table.assignedTo, table.status),
    index('tasks_tenant_lead_idx').on(table.tenantId, table.leadId),
    index('tasks_tenant_opportunity_idx').on(table.tenantId, table.opportunityId),
    index('tasks_tenant_customer_idx').on(table.tenantId, table.customerId),
  ],
);
