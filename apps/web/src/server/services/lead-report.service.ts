import { and, desc, eq, inArray } from 'drizzle-orm';
import { db, leads,
  leadSources,
  leadStatuses,
  leadTemperatures,
} from '../db';
import type { LeadListQuery } from '@pon/shared';
import { buildLeadFilterConditions, listLeads } from './lead.service';

export async function getLeadReport(tenantId: string, query: LeadListQuery) {
  return listLeads(tenantId, query);
}

const CSV_COLUMNS = [
  'leadNumber',
  'leadName',
  'companyName',
  'contactPerson',
  'email',
  'mobile',
  'sourceName',
  'statusName',
  'temperatureName',
  'priority',
  'expectedValue',
  'expectedClosingDate',
  'createdAt',
] as const;

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = value instanceof Date ? value.toISOString() : String(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export async function exportLeadsCsv(
  tenantId: string,
  query: Pick<LeadListQuery, 'search' | 'leadStatusId' | 'leadStageId' | 'leadTemperatureId' | 'priority' | 'leadSourceId' | 'territoryId' | 'salesTeamId' | 'behaviour' | 'assignedTo' | 'dateFrom' | 'dateTo'>,
  /** The bulk-action bar's "Export" — a specific selection, not "everything matching the current filters". Layered on top of the same filter conditions rather than replacing them, so a selection is still tenant-scoped. */
  ids?: string[],
): Promise<string> {
  const where = ids && ids.length > 0 ? and(buildLeadFilterConditions(tenantId, query), inArray(leads.id, ids)) : buildLeadFilterConditions(tenantId, query);
  // Joined so the export carries the tenant's own labels rather than ids.
  const joined = await db
    .select({
      lead: leads,
      statusName: leadStatuses.name,
      temperatureName: leadTemperatures.name,
      sourceName: leadSources.name,
    })
    .from(leads)
    .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
    .leftJoin(leadTemperatures, eq(leadTemperatures.id, leads.leadTemperatureId))
    .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
    .where(where)
    .orderBy(desc(leads.createdAt))
    .limit(5000);
  const rows = joined.map(({ lead, ...master }) => ({ ...lead, ...master }));

  const header = CSV_COLUMNS.join(',');
  const body = rows.map((row) => CSV_COLUMNS.map((col) => csvEscape(row[col])).join(',')).join('\n');
  return `${header}\n${body}\n`;
}
