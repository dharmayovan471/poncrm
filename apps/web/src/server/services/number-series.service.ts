import { and, eq, sql } from 'drizzle-orm';
import { DOCUMENT_NUMBER_PREFIXES, type DocumentType } from '@pon/shared';
import { db, numberSeries } from '../db';

/** Either the root `db` handle or a transaction handle — both expose the same query API. */
export type DbLike = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Allocates the next document number for a tenant, e.g. `PO-00001`.
 *
 * Concurrency: the increment is a single atomic `UPDATE ... RETURNING`, so
 * two simultaneous callers are serialised by Postgres' row lock and can
 * never receive the same number.
 *
 * Gaplessness: pass the caller's transaction handle as `tx`. The increment
 * then rolls back with the rest of the document, so a failed post does not
 * burn a number. This is why a Postgres SEQUENCE is not used here —
 * sequences deliberately survive ROLLBACK and would leave holes in a
 * financial document series.
 */
export async function nextDocumentNumber(tx: DbLike, tenantId: string, docType: DocumentType): Promise<string> {
  const prefix = DOCUMENT_NUMBER_PREFIXES[docType];

  // Insert-if-absent, then increment. The ON CONFLICT DO NOTHING makes the
  // first-ever call for a tenant safe against a concurrent twin.
  //
  // `financialYearId` is always NULL here (this function predates and is
  // unaware of Financial Years — see document-numbering.service.ts for the
  // FY-scoped variant), which is exactly the "continuous" partial unique
  // index's scope, so `where` must say so explicitly: Postgres only infers
  // an unqualified `ON CONFLICT (cols)` against a *non-partial* index, never
  // a partial one, even when the values would obviously satisfy it.
  await tx
    .insert(numberSeries)
    .values({ tenantId, docType, prefix, nextNumber: 1, padding: 5 })
    .onConflictDoNothing({ target: [numberSeries.tenantId, numberSeries.docType], where: sql`financial_year_id is null` });

  const [row] = await tx
    .update(numberSeries)
    .set({ nextNumber: sql`${numberSeries.nextNumber} + 1`, updatedAt: new Date() })
    .where(and(eq(numberSeries.tenantId, tenantId), eq(numberSeries.docType, docType), sql`${numberSeries.financialYearId} is null`))
    .returning({ nextNumber: numberSeries.nextNumber, prefix: numberSeries.prefix, padding: numberSeries.padding });

  if (!row) throw new Error(`Failed to allocate a ${docType} number`);

  // nextNumber now holds the value AFTER increment, so the number just
  // allocated is one less.
  const allocated = row.nextNumber - 1;
  return `${row.prefix}-${String(allocated).padStart(row.padding, '0')}`;
}
