import { and, eq } from 'drizzle-orm';
import {
  defaultTemplateDefinition,
  type TemplateDefinition,
  type TemplateDocumentType,
} from '@pon/shared';
import { db, payslips, quotations, saleOrders, salesInvoices } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { getDefaultTemplate, getTemplateVersionDefinition } from './document-template.service';
import { buildTemplateContext } from './template-context.service';
import { renderTemplateHtml } from './template-render.service';

/**
 * Generating a document for real (spec §22), as opposed to previewing one.
 *
 * The difference that matters is the stamp: the version used is written onto
 * the document, so reprinting it months later reproduces exactly what the
 * customer received — even after the template has been revised half a dozen
 * times. That is what makes §21's guarantee real rather than theoretical.
 */

const TABLES = {
  QUOTATION: quotations,
  SALE_ORDER: saleOrders,
  INVOICE: salesInvoices,
  PAYSLIP: payslips,
} as const;

type StampableType = keyof typeof TABLES;

function tableFor(documentType: TemplateDocumentType) {
  const table = TABLES[documentType as StampableType];
  if (!table) throw new NotFoundError(`${documentType} generation`);
  return table;
}

/** The version already stamped on this document, if it has been generated before. */
async function readStamp(tenantId: string, documentType: TemplateDocumentType, documentId: string): Promise<string | null> {
  const table = tableFor(documentType);
  const [row] = await db
    .select({ templateVersionId: table.templateVersionId })
    .from(table)
    .where(and(eq(table.tenantId, tenantId), eq(table.id, documentId)))
    .limit(1);
  if (!row) throw new NotFoundError('Document');
  return row.templateVersionId ?? null;
}

async function writeStamp(
  tenantId: string,
  documentType: TemplateDocumentType,
  documentId: string,
  versionId: string,
): Promise<void> {
  const table = tableFor(documentType);
  await db
    .update(table)
    .set({ templateVersionId: versionId, updatedAt: new Date() })
    .where(and(eq(table.tenantId, tenantId), eq(table.id, documentId)));
}

export interface GenerateOptions {
  /** Print with a specific template rather than whatever is stamped or default. */
  templateId?: string;
  /**
   * Re-stamp with the chosen template's current version, deliberately replacing
   * what the document was generated with. Without this, a document that already
   * carries a stamp always reprints from that same version.
   */
  regenerate?: boolean;
}

export interface GenerateResult {
  html: string;
  versionId: string | null;
  versionNumber: number | null;
  templateName: string | null;
  /** STAMPED: reprinted from the version on the document. NEW: stamped just now. BUILT_IN: no template configured. */
  source: 'STAMPED' | 'NEW' | 'BUILT_IN';
}

export async function generateDocument(
  tenantId: string,
  documentType: TemplateDocumentType,
  documentId: string,
  options: GenerateOptions = {},
): Promise<GenerateResult> {
  const existingStamp = await readStamp(tenantId, documentType, documentId);

  // A document already generated reprints from its own version unless the user
  // explicitly asks for a different template or a regenerate.
  if (existingStamp && !options.regenerate && !options.templateId) {
    const version = await getTemplateVersionDefinition(tenantId, existingStamp);
    const context = await buildTemplateContext(tenantId, documentType, documentId);
    return {
      html: renderTemplateHtml(version.definition, context),
      versionId: version.id,
      versionNumber: version.versionNumber,
      templateName: null,
      source: 'STAMPED',
    };
  }

  let definition: TemplateDefinition | null = null;
  let versionId: string | null = null;
  let versionNumber: number | null = null;
  let templateName: string | null = null;

  if (options.templateId) {
    const { getDocumentTemplateById } = await import('./document-template.service');
    const template = await getDocumentTemplateById(tenantId, options.templateId);
    if (template.documentType !== documentType) {
      throw new ConflictError('That template is for a different document type');
    }
    if (!template.publishedVersionId) {
      throw new ConflictError('That template has no published version to print with');
    }
    const version = await getTemplateVersionDefinition(tenantId, template.publishedVersionId);
    definition = version.definition;
    versionId = version.id;
    versionNumber = version.versionNumber;
    templateName = template.name;
  } else {
    const fallback = await getDefaultTemplate(tenantId, documentType);
    if (fallback?.publishedVersionId) {
      const version = await getTemplateVersionDefinition(tenantId, fallback.publishedVersionId);
      definition = version.definition;
      versionId = version.id;
      versionNumber = version.versionNumber;
      templateName = fallback.name;
    }
  }

  const context = await buildTemplateContext(tenantId, documentType, documentId);

  // No template configured at all — print the built-in layout, and stamp
  // nothing, so configuring one later still takes effect.
  if (!definition || !versionId) {
    return {
      html: renderTemplateHtml(defaultTemplateDefinition(documentType), context),
      versionId: null,
      versionNumber: null,
      templateName: null,
      source: 'BUILT_IN',
    };
  }

  await writeStamp(tenantId, documentType, documentId, versionId);

  return { html: renderTemplateHtml(definition, context), versionId, versionNumber, templateName, source: 'NEW' };
}
