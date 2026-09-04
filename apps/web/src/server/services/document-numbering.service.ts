import { and, asc, eq, sql } from 'drizzle-orm';
import {
  DOCUMENT_NUMBER_PREFIXES,
  DOCUMENT_TYPES,
  type DocumentType,
  type PreviewDocumentNumberInput,
  type UpsertDocumentNumberConfigInput,
} from '@pon/shared';
import { db, documentNumberConfigs, numberSeries } from '../db';
import { NotFoundError } from '@/lib/http';
import { getCurrentFinancialYear } from './financial-year.service';
import { type DbLike, nextDocumentNumber } from './number-series.service';

export async function listDocumentNumberConfigs(tenantId: string) {
  const rows = await db
    .select()
    .from(documentNumberConfigs)
    .where(eq(documentNumberConfigs.tenantId, tenantId))
    .orderBy(asc(documentNumberConfigs.docType));
  const byType = new Map(rows.map((r) => [r.docType, r]));

  // Every known doc type is always listed — a type nobody has configured yet
  // shows up as a virtual "unconfigured" row so the admin UI always has
  // something to view/edit, without a DB row existing until they save one.
  return DOCUMENT_TYPES.map((docType) => {
    const existing = byType.get(docType);
    if (existing) return { ...existing, isConfigured: true as const };
    return {
      id: null,
      tenantId,
      docType,
      prefix: DOCUMENT_NUMBER_PREFIXES[docType],
      includeCustomerCode: false,
      includeDivisionCode: false,
      includeFinancialYear: false,
      separator: '/',
      startingNumber: 1,
      numberPadding: 5,
      resetType: 'CONTINUOUS' as const,
      patternComponents: ['PREFIX', 'RUNNING_NUMBER'],
      isActive: false,
      isConfigured: false as const,
    };
  });
}

/**
 * Accepts an optional transaction handle for the same reason
 * `getCurrentFinancialYear` does — `allocateDocumentNumber` runs inside the
 * caller's `db.transaction`, and borrowing a second pool connection here
 * instead of reusing that one is exactly what let a burst of concurrent
 * document creates deadlock the (small, default-sized) connection pool.
 */
export async function getDocumentNumberConfig(tenantId: string, docType: DocumentType, conn: DbLike = db) {
  const [row] = await conn
    .select()
    .from(documentNumberConfigs)
    .where(and(eq(documentNumberConfigs.tenantId, tenantId), eq(documentNumberConfigs.docType, docType)))
    .limit(1);
  return row ?? null;
}

export async function upsertDocumentNumberConfig(
  tenantId: string,
  docType: DocumentType,
  input: UpsertDocumentNumberConfigInput,
  actorId: string,
) {
  const existing = await getDocumentNumberConfig(tenantId, docType);
  const values = {
    prefix: input.prefix,
    includeCustomerCode: input.includeCustomerCode,
    includeDivisionCode: input.includeDivisionCode,
    includeFinancialYear: input.includeFinancialYear,
    separator: input.separator,
    startingNumber: input.startingNumber,
    numberPadding: input.numberPadding,
    resetType: input.resetType,
    patternComponents: input.patternComponents,
    isActive: input.isActive,
  };

  if (existing) {
    const [updated] = await db
      .update(documentNumberConfigs)
      .set({ ...values, updatedBy: actorId, updatedAt: new Date() })
      .where(and(eq(documentNumberConfigs.tenantId, tenantId), eq(documentNumberConfigs.docType, docType)))
      .returning();
    return updated!;
  }

  const [created] = await db
    .insert(documentNumberConfigs)
    .values({ tenantId, docType, ...values, createdBy: actorId })
    .returning();
  return created!;
}

/** Assembles the pattern purely in memory — no sequence is touched, so this is safe to call on every keystroke. */
export async function previewDocumentNumber(tenantId: string, input: PreviewDocumentNumberInput) {
  let financialYearDescription: string | null = null;
  if (input.includeFinancialYear) {
    const fy = await getCurrentFinancialYear(tenantId);
    if (!fy) throw new NotFoundError('A current financial year (set one under Financial Years first)');
    financialYearDescription = fy.description;
  }
  return assemble(input.patternComponents, {
    prefix: input.prefix,
    separator: input.separator,
    customerCode: input.includeCustomerCode ? 'SAMPLE-CUSTOMER' : undefined,
    divisionCode: input.includeDivisionCode ? 'SAMPLE-DIV' : undefined,
    financialYearDescription: financialYearDescription ?? undefined,
    runningNumber: String(input.startingNumber).padStart(input.numberPadding, '0'),
  });
}

function assemble(
  components: readonly string[],
  parts: { prefix: string; separator: string; customerCode?: string; divisionCode?: string; financialYearDescription?: string; runningNumber: string },
): string {
  const segments = components.map((c) => {
    switch (c) {
      case 'PREFIX':
        return parts.prefix;
      case 'CUSTOMER_CODE':
        return parts.customerCode ?? '';
      case 'DIVISION_CODE':
        return parts.divisionCode ?? '';
      case 'FINANCIAL_YEAR':
        return parts.financialYearDescription ?? '';
      case 'RUNNING_NUMBER':
        return parts.runningNumber;
      default:
        return '';
    }
  });
  return segments.filter((s) => s !== '').join(parts.separator);
}

/**
 * Allocates the next number for a document, honouring the tenant's
 * Document Number Configuration when one exists and is active. Falls back
 * to the plain `nextDocumentNumber` (today's exact PREFIX-00001 behaviour)
 * for any doc type nobody has configured — this is the entire backward-
 * compatibility guarantee, not a convention: nothing changes until an admin
 * explicitly opts a doc type in.
 */
export async function allocateDocumentNumber(
  tx: DbLike,
  tenantId: string,
  docType: DocumentType,
  opts: { customerCode?: string; supplierCode?: string; divisionCode?: string } = {},
): Promise<string> {
  const config = await getDocumentNumberConfig(tenantId, docType, tx);
  if (!config || !config.isActive) {
    return nextDocumentNumber(tx, tenantId, docType);
  }

  let financialYearId: string | null = null;
  let financialYearDescription: string | undefined;
  if (config.includeFinancialYear) {
    const fy = await getCurrentFinancialYear(tenantId, tx);
    if (!fy) throw new NotFoundError('A current financial year (set one under Financial Years first)');
    financialYearDescription = fy.description;
    if (config.resetType === 'YEARLY') financialYearId = fy.id;
  }

  const allocated = await allocateFromSeries(tx, tenantId, docType, financialYearId, config.startingNumber, config.numberPadding);
  const code = opts.customerCode ?? opts.supplierCode;

  return assemble(config.patternComponents as string[], {
    prefix: config.prefix,
    separator: config.separator,
    customerCode: config.includeCustomerCode ? code : undefined,
    divisionCode: config.includeDivisionCode ? opts.divisionCode : undefined,
    financialYearDescription,
    runningNumber: allocated,
  });
}

/** Same atomic seed-then-increment shape as `nextDocumentNumber`, scoped additionally by `financialYearId` (nullable = continuous). */
async function allocateFromSeries(
  tx: DbLike,
  tenantId: string,
  docType: DocumentType,
  financialYearId: string | null,
  startingNumber: number,
  padding: number,
): Promise<string> {
  // Each branch's target+where must match one of the two partial unique
  // indexes exactly (see number-series.schema.ts) — Postgres requires the
  // ON CONFLICT target to name the specific partial index being upserted into.
  await tx
    .insert(numberSeries)
    .values({ tenantId, docType, financialYearId, prefix: DOCUMENT_NUMBER_PREFIXES[docType], nextNumber: startingNumber, padding })
    .onConflictDoNothing(
      financialYearId
        ? { target: [numberSeries.tenantId, numberSeries.docType, numberSeries.financialYearId], where: sql`financial_year_id is not null` }
        : { target: [numberSeries.tenantId, numberSeries.docType], where: sql`financial_year_id is null` },
    );

  const scopeCondition = financialYearId
    ? and(eq(numberSeries.tenantId, tenantId), eq(numberSeries.docType, docType), eq(numberSeries.financialYearId, financialYearId))
    : and(eq(numberSeries.tenantId, tenantId), eq(numberSeries.docType, docType), sql`${numberSeries.financialYearId} is null`);

  const [row] = await tx
    .update(numberSeries)
    .set({ nextNumber: sql`${numberSeries.nextNumber} + 1`, updatedAt: new Date() })
    .where(scopeCondition)
    .returning({ nextNumber: numberSeries.nextNumber });

  if (!row) throw new Error(`Failed to allocate a ${docType} number`);
  return String(row.nextNumber - 1).padStart(padding, '0');
}
