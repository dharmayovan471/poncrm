import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { ConsentChannel, ConsentListQuery, RecordConsentInput } from '@pon/shared';
import { contacts, db, leads, marketingConsents } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

/**
 * Marketing consent.
 *
 * The log is append-only: recording a decision inserts a row and never touches
 * an earlier one. "Current consent" is therefore always a query for the most
 * recent row per (subject, channel), never a stored flag that could drift out
 * of step with the history that is supposed to justify it.
 */

/**
 * The current decision for each of these subjects on one channel.
 *
 * `distinct on` picks the newest row per subject in the database rather than
 * hauling every historical decision back to be reduced here — a subject who has
 * unsubscribed and resubscribed a dozen times still costs one row.
 *
 * The id list goes through `inArray` rather than an interpolated array: Drizzle
 * expands a bound JS array into a parameter *list*, so `= any($3, $4, …)` is a
 * record, not an array, and Postgres refuses to cast it.
 */
async function latestConsent(
  tenantId: string,
  channel: ConsentChannel,
  subject: 'lead' | 'contact',
  ids: string[],
): Promise<Array<{ subjectId: string; status: string }>> {
  if (ids.length === 0) return [];
  const column = subject === 'lead' ? marketingConsents.leadId : marketingConsents.contactId;

  return db
    .select({ subjectId: sql<string>`subject_id`, status: sql<string>`status` })
    .from(
      sql`(
        select distinct on (${column}) ${column} as subject_id, status
        from marketing_consents
        where tenant_id = ${tenantId}
          and channel = ${channel}
          and ${inArray(column, ids)}
        order by ${column}, recorded_at desc, id desc
      ) latest`,
    );
}

/**
 * Subjects who have explicitly opted OUT of a channel.
 *
 * Note what this deliberately does not do: it does not treat the absence of a
 * record as an opt-out. A tenant's existing leads predate this table, and
 * refusing to contact all of them would make every campaign unusable on real
 * data. The stated rule is "do not expose contacts who have opted out", and an
 * opt-out is a decision someone actually recorded. Subjects with no record at
 * all are reported separately as `withoutConsent` so the gap stays visible
 * rather than being silently resolved in either direction.
 */
export async function findOptedOut(
  tenantId: string,
  channel: ConsentChannel,
  subject: 'lead' | 'contact',
  ids: string[],
): Promise<Set<string>> {
  const rows = await latestConsent(tenantId, channel, subject, ids);
  return new Set(rows.filter((r) => r.status === 'OPTED_OUT').map((r) => r.subjectId));
}

/** The three-way split, so the people with no recorded decision stay visible. */
export async function consentBreakdown(
  tenantId: string,
  channel: ConsentChannel,
  subject: 'lead' | 'contact',
  ids: string[],
): Promise<{ optedIn: number; optedOut: number; withoutConsent: number }> {
  const rows = await latestConsent(tenantId, channel, subject, ids);
  return {
    optedIn: rows.filter((r) => r.status === 'OPTED_IN').length,
    optedOut: rows.filter((r) => r.status === 'OPTED_OUT').length,
    withoutConsent: ids.length - rows.length,
  };
}

/** Verifies the subject is this tenant's before writing consent against it. */
async function assertSubject(tenantId: string, input: RecordConsentInput) {
  if (input.leadId) {
    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, input.leadId), eq(leads.tenantId, tenantId), isNull(leads.deletedAt)))
      .limit(1);
    if (!lead) throw new NotFoundError('Lead');
    return;
  }
  const [contact] = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.id, input.contactId!), eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)))
    .limit(1);
  if (!contact) throw new NotFoundError('Contact');
}

export async function recordConsent(tenantId: string, input: RecordConsentInput, recordedBy: string) {
  await assertSubject(tenantId, input);

  const [row] = await db
    .insert(marketingConsents)
    .values({
      tenantId,
      leadId: input.leadId,
      contactId: input.contactId,
      channel: input.channel,
      status: input.status,
      source: input.source,
      reason: input.reason,
      recordedBy,
    })
    .returning();

  if (!row) throw new ConflictError('Failed to record consent');
  return row;
}

/** The full decision history for one subject, newest first. */
export async function listConsent(tenantId: string, query: ConsentListQuery) {
  const conditions = [eq(marketingConsents.tenantId, tenantId)];
  if (query.leadId) conditions.push(eq(marketingConsents.leadId, query.leadId));
  if (query.contactId) conditions.push(eq(marketingConsents.contactId, query.contactId));
  if (query.channel) conditions.push(eq(marketingConsents.channel, query.channel));

  const history = await db
    .select()
    .from(marketingConsents)
    .where(and(...conditions))
    .orderBy(desc(marketingConsents.recordedAt), desc(marketingConsents.id));

  // The current position per channel, derived from the history rather than
  // stored alongside it.
  const current: Record<string, { status: string; recordedAt: Date; source: string }> = {};
  for (const row of history) {
    if (!current[row.channel]) {
      current[row.channel] = { status: row.status, recordedAt: row.recordedAt, source: row.source };
    }
  }

  return { current, history };
}

/**
 * Bulk opt-out, for honouring an unsubscribe that arrives against several
 * channels at once. Still one row per decision — the log stays complete.
 */
export async function optOutAll(
  tenantId: string,
  subject: { leadId?: string; contactId?: string },
  channels: ConsentChannel[],
  reason: string | undefined,
  recordedBy: string,
) {
  if (channels.length === 0) throw new ConflictError('Choose at least one channel');
  await assertSubject(tenantId, { ...subject, channel: channels[0]!, status: 'OPTED_OUT', source: 'REQUEST' });

  return db
    .insert(marketingConsents)
    .values(
      channels.map((channel) => ({
        tenantId,
        leadId: subject.leadId,
        contactId: subject.contactId,
        channel,
        status: 'OPTED_OUT' as const,
        source: 'REQUEST' as const,
        reason,
        recordedBy,
      })),
    )
    .returning();
}

/** Every lead or contact carrying an opt-out, for the consent register screen. */
export async function listOptedOutSubjects(tenantId: string, channel?: ConsentChannel) {
  const rows = await db
    .select({
      id: marketingConsents.id,
      leadId: marketingConsents.leadId,
      contactId: marketingConsents.contactId,
      channel: marketingConsents.channel,
      status: marketingConsents.status,
      source: marketingConsents.source,
      reason: marketingConsents.reason,
      recordedAt: marketingConsents.recordedAt,
      leadName: leads.leadName,
      leadNumber: leads.leadNumber,
      contactName: contacts.contactName,
    })
    .from(marketingConsents)
    .leftJoin(leads, eq(leads.id, marketingConsents.leadId))
    .leftJoin(contacts, eq(contacts.id, marketingConsents.contactId))
    .where(
      and(
        eq(marketingConsents.tenantId, tenantId),
        ...(channel ? [eq(marketingConsents.channel, channel)] : []),
      ),
    )
    .orderBy(desc(marketingConsents.recordedAt))
    .limit(500);

  // Only the latest row per (subject, channel) represents where someone stands.
  const seen = new Set<string>();
  const current = rows.filter((r) => {
    const key = `${r.leadId ?? r.contactId}:${r.channel}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return current.filter((r) => r.status === 'OPTED_OUT');
}
