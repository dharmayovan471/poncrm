import { eq, isNull, and } from 'drizzle-orm';
import { CUSTOMER_CATEGORIES, type CustomerCategory } from '@pon/shared';
import { db, leadSources, leadStatuses, leadTemperatures } from '../db';
import { createLead } from './lead.service';
import { HttpError } from '@/lib/http';

/**
 * A small hand-rolled CSV line splitter (quoted fields, embedded commas/
 * quotes) rather than a new dependency — this app already prefers hand-rolled
 * over pulling in a library for well-defined, bounded formats (see the
 * dashboard's own hand-rolled SVG charts).
 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const pushField = () => { row.push(field); field = ''; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      pushField();
    } else if (ch === '\n') {
      pushRow();
    } else if (ch === '\r') {
      // ignore, \n handles the line break
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

const MAX_IMPORT_ROWS = 500;

export interface LeadImportRowResult {
  row: number;
  success: boolean;
  leadNumber?: string;
  message?: string;
}

/**
 * Imports leads from a CSV whose header row uses the same human-readable
 * column names Export produces (`leadName`, `companyName`, `sourceName`,
 * `statusName`, `temperatureName`, ...) — round-trip friendly,
 * and nobody pastes raw UUIDs into a spreadsheet. Each row goes through the
 * exact same `createLead` every manual Create Lead submission already uses,
 * so duplicate detection, division validation and document numbering all
 * behave identically; `confirmDuplicate: true` is forced since there is no
 * interactive prompt during a bulk import.
 */
export async function importLeadsFromCsv(tenantId: string, csvText: string, createdBy: string) {
  const rows = parseCsv(csvText);
  if (rows.length === 0) return { imported: 0, failed: 0, results: [] as LeadImportRowResult[] };

  const header = rows[0]!.map((h) => h.trim());
  const dataRows = rows.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new HttpError(400, `Import is capped at ${MAX_IMPORT_ROWS} rows per file — this file has ${dataRows.length}.`, 'BAD_REQUEST');
  }

  const [sources, statuses, temperatures] = await Promise.all([
    db.select({ id: leadSources.id, name: leadSources.name }).from(leadSources).where(and(eq(leadSources.tenantId, tenantId), isNull(leadSources.deletedAt))),
    db.select({ id: leadStatuses.id, name: leadStatuses.name }).from(leadStatuses).where(and(eq(leadStatuses.tenantId, tenantId), isNull(leadStatuses.deletedAt))),
    db.select({ id: leadTemperatures.id, name: leadTemperatures.name }).from(leadTemperatures).where(and(eq(leadTemperatures.tenantId, tenantId), isNull(leadTemperatures.deletedAt))),
  ]);
  const byName = (list: { id: string; name: string }[], name: string | undefined) =>
    name ? list.find((x) => x.name.toLowerCase() === name.trim().toLowerCase())?.id : undefined;

  const col = (r: string[], key: string): string | undefined => {
    const idx = header.indexOf(key);
    return idx === -1 ? undefined : r[idx]?.trim() || undefined;
  };

  const results: LeadImportRowResult[] = [];
  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i]!;
    const rowNumber = i + 2; // +1 for header, +1 for 1-indexing
    const leadName = col(r, 'leadName');
    if (!leadName) {
      results.push({ row: rowNumber, success: false, message: 'leadName is required' });
      continue;
    }
    const expectedValueRaw = col(r, 'expectedValue');
    const expectedValue = expectedValueRaw ? Number(expectedValueRaw) : undefined;
    const rawCustomerCategory = col(r, 'customerCategory')?.toUpperCase().replace(/[\s-]+/g, '_');
    // Not every import sheet names a Customer Type — defaults to New Customer
    // rather than failing the whole row over one optional column.
    const customerCategory = (CUSTOMER_CATEGORIES as readonly string[]).includes(rawCustomerCategory ?? '')
      ? (rawCustomerCategory as CustomerCategory)
      : 'NEW_CUSTOMER';

    try {
      const lead = await createLead(
        tenantId,
        {
          leadName,
          companyName: col(r, 'companyName'),
          contactPerson: col(r, 'contactPerson'),
          email: col(r, 'email'),
          mobile: col(r, 'mobile'),
          leadSourceId: byName(sources, col(r, 'sourceName')),
          leadStatusId: byName(statuses, col(r, 'statusName')),
          leadTemperatureId: byName(temperatures, col(r, 'temperatureName')),
          expectedValue: expectedValue !== undefined && !Number.isNaN(expectedValue) ? expectedValue : undefined,
          expectedClosingDate: col(r, 'expectedClosingDate'),
          customerCategory,
          confirmDuplicate: true,
        },
        createdBy,
      );
      results.push({ row: rowNumber, success: true, leadNumber: lead.leadNumber });
    } catch (err) {
      results.push({ row: rowNumber, success: false, message: err instanceof Error ? err.message : 'Import failed' });
    }
  }

  return { imported: results.filter((r) => r.success).length, failed: results.filter((r) => !r.success).length, results };
}
