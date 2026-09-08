import { sql } from 'drizzle-orm';
import type { AiEntityType } from '@pon/shared';
import { db } from '../../db';
import { predictMany } from './prediction.service';

/**
 * Scores records that have never been scored.
 *
 * Predictions are normally created lazily — when a record is opened, listed or
 * edited — which is right for steady-state use but leaves a new tenant looking
 * at an empty AI dashboard until someone has browsed the whole book. This is the
 * one-off catch-up.
 *
 * Deliberately bounded: each call scores at most `max` records and reports how
 * many are left, so the caller loops rather than holding a single request open
 * across several thousand rows. An unbounded backfill is how you turn a useful
 * feature into a request timeout.
 */

const CHUNK = 50;

export interface BackfillOutcome {
  entityType: AiEntityType;
  /** Records that had no live prediction before this call. */
  pending: number;
  scored: number;
  /** Still unscored after this call — zero means the backfill is complete. */
  remaining: number;
}

/** Open records with no live prediction. Closed ones are excluded: they are never scored. */
async function findUnscored(tenantId: string, entityType: AiEntityType, limit: number): Promise<string[]> {
  const rows =
    entityType === 'LEAD'
      ? await db.execute<{ id: string }>(sql`
          select l.id
          from leads l
          left join lead_statuses s on s.id = l.lead_status_id
          where l.tenant_id = ${tenantId} and l.deleted_at is null
            and coalesce(s.behaviour, 'OPEN') not in ('CONVERTED', 'LOST')
            and not exists (
              select 1 from ai_predictions p
              where p.entity_id = l.id and p.entity_type = 'LEAD' and p.expires_at is null
            )
          order by l.created_at desc
          limit ${limit}
        `)
      : await db.execute<{ id: string }>(sql`
          select o.id
          from opportunities o
          where o.tenant_id = ${tenantId} and o.deleted_at is null
            and o.won_at is null and o.lost_at is null
            and not exists (
              select 1 from ai_predictions p
              where p.entity_id = o.id and p.entity_type = 'OPPORTUNITY' and p.expires_at is null
            )
          order by o.created_at desc
          limit ${limit}
        `);

  return rows.rows.map((r) => r.id);
}

async function countUnscored(tenantId: string, entityType: AiEntityType): Promise<number> {
  const [row] = (
    await db.execute<{ n: number }>(
      entityType === 'LEAD'
        ? sql`
            select count(*)::int as n
            from leads l
            left join lead_statuses s on s.id = l.lead_status_id
            where l.tenant_id = ${tenantId} and l.deleted_at is null
              and coalesce(s.behaviour, 'OPEN') not in ('CONVERTED', 'LOST')
              and not exists (
                select 1 from ai_predictions p
                where p.entity_id = l.id and p.entity_type = 'LEAD' and p.expires_at is null
              )
          `
        : sql`
            select count(*)::int as n
            from opportunities o
            where o.tenant_id = ${tenantId} and o.deleted_at is null
              and o.won_at is null and o.lost_at is null
              and not exists (
                select 1 from ai_predictions p
                where p.entity_id = o.id and p.entity_type = 'OPPORTUNITY' and p.expires_at is null
              )
          `,
    )
  ).rows;
  return Number(row?.n ?? 0);
}

export async function backfill(tenantId: string, entityType: AiEntityType, max: number): Promise<BackfillOutcome> {
  const pending = await countUnscored(tenantId, entityType);
  const ids = await findUnscored(tenantId, entityType, max);

  let scored = 0;
  // Chunked so one feature query never has to carry hundreds of bound ids, and
  // so a failure part-way through still leaves the work already done persisted.
  for (let i = 0; i < ids.length; i += CHUNK) {
    const batch = ids.slice(i, i + CHUNK);
    const results = await predictMany(tenantId, entityType, batch);
    scored += results.size;
  }

  return { entityType, pending, scored, remaining: Math.max(0, pending - scored) };
}
