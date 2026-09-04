import { and, desc, eq } from 'drizzle-orm';
import { db, notifications } from '../db';
import { getDueFollowUps } from './lead-follow-up.service';
import { getDueTasks } from './task.service';
import { NotFoundError } from '@/lib/http';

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

export async function listNotifications(tenantId: string, userId: string) {
  await ensureFollowUpReminders(tenantId);
  await ensureTaskReminders(tenantId);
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
