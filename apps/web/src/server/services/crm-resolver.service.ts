import { and, asc, eq, isNull } from 'drizzle-orm';
import type { LeadBehaviour } from '@pon/shared';
import {
  customers,
  db,
  industries,
  leadSources,
  leadStages,
  leadStatuses,
  leadTemperatures,
  lostReasons,
  salesTeams,
  territories,
} from '../db';

import { ConflictError } from '@/lib/http';

/** Any CRM master table: tenant-scoped, soft-deletable, uuid keyed. */
type PgTableWithId =
  | typeof leadStatuses
  | typeof leadStages
  | typeof leadSources
  | typeof leadTemperatures
  | typeof industries
  | typeof territories
  | typeof salesTeams
  | typeof lostReasons
  | typeof customers;

/**
 * Resolves a tenant's status/stage rows by what they *mean*, not what they are
 * called.
 *
 * Every lead transition used to hardcode a label — `status: 'CONVERTED'`. Once
 * a tenant can rename that row, or add "Closed - Order Booked" beside it, the
 * label stops being a reliable handle. These lookups are the single place the
 * engine turns an intent ("this lead converted") into whichever row that
 * tenant uses for it.
 */

/** The tenant's status row for a behaviour. Lowest sort order wins when several match. */
export async function resolveStatusByBehaviour(tenantId: string, behaviour: LeadBehaviour) {
  const [row] = await db
    .select()
    .from(leadStatuses)
    .where(and(eq(leadStatuses.tenantId, tenantId), eq(leadStatuses.behaviour, behaviour), isNull(leadStatuses.deletedAt)))
    .orderBy(asc(leadStatuses.sortOrder))
    .limit(1);

  if (!row) {
    throw new ConflictError(
      `No lead status is configured with the "${behaviour}" behaviour. Add one under CRM Setup before using this action.`,
    );
  }
  return row;
}

/** The tenant's stage row for a behaviour, used to keep stage in step with status. */
export async function resolveStageByBehaviour(tenantId: string, behaviour: LeadBehaviour) {
  const [row] = await db
    .select()
    .from(leadStages)
    .where(and(eq(leadStages.tenantId, tenantId), eq(leadStages.behaviour, behaviour), isNull(leadStages.deletedAt)))
    .orderBy(asc(leadStages.sortOrder))
    .limit(1);
  return row ?? null;
}

/** The status a newly captured lead starts in. */
export async function resolveDefaultStatus(tenantId: string) {
  const [preferred] = await db
    .select()
    .from(leadStatuses)
    .where(and(eq(leadStatuses.tenantId, tenantId), eq(leadStatuses.isDefault, true), isNull(leadStatuses.deletedAt)))
    .limit(1);
  if (preferred) return preferred;

  // No explicit default: fall back to the first OPEN status rather than
  // refusing to create the lead.
  return resolveStatusByBehaviour(tenantId, 'OPEN');
}

export async function resolveDefaultStage(tenantId: string) {
  const [preferred] = await db
    .select()
    .from(leadStages)
    .where(and(eq(leadStages.tenantId, tenantId), eq(leadStages.isDefault, true), isNull(leadStages.deletedAt)))
    .limit(1);
  if (preferred) return preferred;
  return resolveStageByBehaviour(tenantId, 'OPEN');
}

/**
 * Validates every client-supplied CRM master id on a lead payload.
 *
 * The ids arrive from the browser. Without this the only thing stopping a lead
 * being classified with another tenant's row is the foreign key, which fires
 * as an unhandled 500 rather than a usable error — and would not fire at all
 * for a row belonging to a different tenant of this same database.
 */
export async function assertLeadMastersBelongToTenant(
  tenantId: string,
  input: {
    leadSourceId?: string | null;
    leadStatusId?: string | null;
    leadStageId?: string | null;
    leadTemperatureId?: string | null;
    industryId?: string | null;
    territoryId?: string | null;
    salesTeamId?: string | null;
    lostReasonId?: string | null;
    customerId?: string | null;
  },
) {
  const checks: Array<[string | null | undefined, PgTableWithId, string]> = [
    [input.leadSourceId, leadSources, 'lead source'],
    [input.leadStatusId, leadStatuses, 'lead status'],
    [input.leadStageId, leadStages, 'lead stage'],
    [input.leadTemperatureId, leadTemperatures, 'lead temperature'],
    [input.industryId, industries, 'industry'],
    [input.territoryId, territories, 'territory'],
    [input.salesTeamId, salesTeams, 'sales team'],
    [input.lostReasonId, lostReasons, 'lost reason'],
    [input.customerId, customers, 'customer'],
  ];

  for (const [id, table, label] of checks) {
    if (!id) continue;
    const [row] = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, id), eq(table.tenantId, tenantId), isNull(table.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError(`That ${label} does not exist`);
  }
}
