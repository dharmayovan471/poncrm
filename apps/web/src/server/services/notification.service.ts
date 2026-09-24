import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { customers, db, notifications, permissions as permissionsTable, rolePermissions, roles, saleOrders, salesInvoices, userRoles, users } from '../db';
import { getDueFollowUps } from './lead-follow-up.service';
import { getDueTasks } from './task.service';
import { NotFoundError } from '@/lib/http';

/**
 * The one generic, reusable insert every event-triggered notification should
 * call — nothing did before this, each reminder inlined its own `db.insert`.
 * Kept fire-and-forget by callers (never allowed to fail the mutation it
 * follows), same discipline as `audit()`.
 */
export async function createNotification(params: {
  tenantId: string;
  userId: string;
  type: string;
  title: string;
  message?: string | null;
  entity?: string;
  entityId?: string;
}): Promise<void> {
  await db.insert(notifications).values({
    tenantId: params.tenantId,
    userId: params.userId,
    type: params.type,
    title: params.title,
    message: params.message ?? null,
    entity: params.entity,
    entityId: params.entityId,
  });
}

/**
 * Every active user in this tenant holding the given permission, via the
 * same role -> role_permissions -> permissions join
 * `resolveTenantUserPermissions` uses in the forward direction (auth.service.ts).
 * Sale Order approval has no per-order assigned approver — anyone holding
 * SO_APPROVE may decide any pending order — so "notify the approvers" means
 * this whole set, not a single assignee.
 */
export async function findUsersWithPermission(tenantId: string, permissionCode: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ userId: users.id })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissions.permissionId))
    .where(and(eq(users.tenantId, tenantId), isNull(users.deletedAt), eq(users.isActive, true), eq(permissionsTable.code, permissionCode)));
  return rows.map((r) => r.userId);
}

/** Notifies every user in the tenant holding `permissionCode` — used for "approval required" style broadcasts with no single assignee. */
export async function notifyPermissionHolders(
  tenantId: string,
  permissionCode: string,
  params: { type: string; title: string; message?: string | null; entity?: string; entityId?: string },
): Promise<void> {
  const userIds = await findUsersWithPermission(tenantId, permissionCode);
  await Promise.all(userIds.map((userId) => createNotification({ tenantId, userId, ...params })));
}

/** How each follow-up type reads in a reminder title — "Call due", not "CALL due". */
const FOLLOWUP_TYPE_LABEL: Record<string, string> = {
  CALL: 'Call', EMAIL: 'Email', VISIT: 'Visit', MEETING: 'Meeting', WHATSAPP: 'WhatsApp message', DEMO: 'Demo',
  SITE_VISIT: 'Site visit', TECHNICAL_DISCUSSION: 'Technical discussion', COMMERCIAL_DISCUSSION: 'Commercial discussion',
  PROPOSAL: 'Proposal', FOLLOW_UP: 'Follow-up', OTHER: 'Follow-up',
};

/**
 * No cron/scheduler exists yet, so due/overdue follow-up reminders are
 * synthesized as real (persisted, mark-readable) notification rows on read,
 * deduplicated so repeated calls don't spam duplicates.
 */
async function ensureFollowUpReminders(tenantId: string): Promise<void> {
  const due = await getDueFollowUps(tenantId);

  for (const { followUp, leadName } of due) {
    const recipient = followUp.assignedTo ?? followUp.createdBy;
    if (!recipient) continue;

    const existing = await db.query.notifications.findFirst({
      where: and(eq(notifications.tenantId, tenantId), eq(notifications.entity, 'FOLLOWUP'), eq(notifications.entityId, followUp.id), eq(notifications.isRead, false)),
    });
    if (existing) continue;

    const typeLabel = FOLLOWUP_TYPE_LABEL[followUp.followUpType] ?? 'Follow-up';
    await db.insert(notifications).values({
      tenantId,
      userId: recipient,
      type: 'FOLLOWUP_REMINDER',
      title: `${typeLabel} due: ${leadName}`,
      message: followUp.remarks ?? `${typeLabel} scheduled for ${followUp.followUpDate}`,
      entity: 'FOLLOWUP',
      entityId: followUp.id,
    });
  }
}

/** Same synthesize-on-read, dedupe-by-unread pattern as follow-up reminders. */
async function ensureTaskReminders(tenantId: string): Promise<void> {
  const due = await getDueTasks(tenantId);

  for (const task of due) {
    const recipient = task.assignedTo ?? task.createdBy;
    if (!recipient) continue;

    const existing = await db.query.notifications.findFirst({
      where: and(eq(notifications.tenantId, tenantId), eq(notifications.entity, 'TASK'), eq(notifications.entityId, task.id), eq(notifications.isRead, false)),
    });
    if (existing) continue;

    const overdue = task.dueDate < new Date().toISOString().slice(0, 10);
    await db.insert(notifications).values({
      tenantId,
      userId: recipient,
      type: overdue ? 'TASK_OVERDUE' : 'TASK_DUE',
      title: `${overdue ? 'Overdue' : 'Due today'}: ${task.title}`,
      message: task.relatedLabel ? `Related to ${task.relatedLabel}` : task.description,
      entity: 'TASK',
      entityId: task.id,
    });
  }
}

/**
 * Delivery due/overdue — same synthesize-on-read pattern, since no cron
 * exists. Recipient is the sale order's createdBy: sale_orders has no
 * assignedTo/salesperson column (only a team-level salesTeamId), so the
 * creator is the only individual genuinely tied to the order.
 */
async function ensureSalesDeliveryReminders(tenantId: string): Promise<void> {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  const rows = await db
    .select({
      id: saleOrders.id,
      orderNumber: saleOrders.orderNumber,
      customerName: customers.customerName,
      expectedDeliveryDate: saleOrders.expectedDeliveryDate,
      createdBy: saleOrders.createdBy,
    })
    .from(saleOrders)
    .innerJoin(customers, eq(customers.id, saleOrders.customerId))
    .where(
      and(
        eq(saleOrders.tenantId, tenantId),
        isNull(saleOrders.deletedAt),
        sql`${saleOrders.status} in ('CONFIRMED', 'PARTIALLY_FULFILLED')`,
        sql`${saleOrders.expectedDeliveryDate} is not null and ${saleOrders.expectedDeliveryDate} <= ${tomorrow}`,
      ),
    );

  for (const order of rows) {
    if (!order.createdBy || !order.expectedDeliveryDate) continue;

    const existing = await db.query.notifications.findFirst({
      where: and(eq(notifications.tenantId, tenantId), eq(notifications.entity, 'SALE_ORDER_DELIVERY'), eq(notifications.entityId, order.id), eq(notifications.isRead, false)),
    });
    if (existing) continue;

    const overdue = order.expectedDeliveryDate < today;
    await db.insert(notifications).values({
      tenantId,
      userId: order.createdBy,
      type: overdue ? 'DELIVERY_OVERDUE' : 'DELIVERY_DUE',
      title: `${overdue ? 'Delivery overdue' : 'Delivery due'}: ${order.orderNumber} — ${order.customerName}`,
      message: `Expected delivery date: ${order.expectedDeliveryDate}`,
      entity: 'SALE_ORDER_DELIVERY',
      entityId: order.id,
    });
  }
}

/** Payment due/overdue on live sales invoices — same reasoning as delivery reminders above, recipient is the invoice's own createdBy. */
async function ensureSalesInvoiceReminders(tenantId: string): Promise<void> {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  const rows = await db
    .select({
      id: salesInvoices.id,
      invoiceNumber: salesInvoices.invoiceNumber,
      customerName: customers.customerName,
      dueDate: salesInvoices.dueDate,
      createdBy: salesInvoices.createdBy,
    })
    .from(salesInvoices)
    .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
    .where(
      and(
        eq(salesInvoices.tenantId, tenantId),
        isNull(salesInvoices.deletedAt),
        sql`${salesInvoices.status} in ('ISSUED', 'PARTIALLY_PAID')`,
        sql`${salesInvoices.dueDate} is not null and ${salesInvoices.dueDate} <= ${tomorrow}`,
      ),
    );

  for (const invoice of rows) {
    if (!invoice.createdBy || !invoice.dueDate) continue;

    const existing = await db.query.notifications.findFirst({
      where: and(eq(notifications.tenantId, tenantId), eq(notifications.entity, 'SALES_INVOICE_PAYMENT'), eq(notifications.entityId, invoice.id), eq(notifications.isRead, false)),
    });
    if (existing) continue;

    const overdue = invoice.dueDate < today;
    await db.insert(notifications).values({
      tenantId,
      userId: invoice.createdBy,
      type: overdue ? 'PAYMENT_OVERDUE' : 'PAYMENT_DUE',
      title: `${overdue ? 'Payment overdue' : 'Payment due'}: ${invoice.invoiceNumber} — ${invoice.customerName}`,
      message: `Due date: ${invoice.dueDate}`,
      entity: 'SALES_INVOICE_PAYMENT',
      entityId: invoice.id,
    });
  }
}

export async function listNotifications(tenantId: string, userId: string) {
  await ensureFollowUpReminders(tenantId);
  await ensureTaskReminders(tenantId);
  await ensureSalesDeliveryReminders(tenantId);
  await ensureSalesInvoiceReminders(tenantId);
  return db
    .select()
    .from(notifications)
    .where(and(eq(notifications.tenantId, tenantId), eq(notifications.userId, userId)))
    .orderBy(desc(notifications.createdAt))
    .limit(100);
}

export async function markNotificationRead(tenantId: string, userId: string, id: string) {
  const existing = await db.query.notifications.findFirst({
    where: and(eq(notifications.id, id), eq(notifications.tenantId, tenantId), eq(notifications.userId, userId)),
  });
  if (!existing) throw new NotFoundError('Notification');
  await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
}

export async function markAllNotificationsRead(tenantId: string, userId: string) {
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.tenantId, tenantId), eq(notifications.userId, userId), eq(notifications.isRead, false)));
}
