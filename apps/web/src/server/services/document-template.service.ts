import { and, asc, desc, eq, ilike, isNull, sql } from 'drizzle-orm';
import {
  defaultTemplateDefinition,
  type CreateDocumentTemplateInput,
  type DocumentTemplateListQuery,
  type TemplateDefinition,
  type TemplateDocumentType,
  type UpdateDocumentTemplateInput,
} from '@pon/shared';
import { db, documentTemplateVersions, documentTemplates } from '../db';
import type { DbLike } from './number-series.service';
import { ConflictError, NotFoundError } from '@/lib/http';

/** The working-draft row always carries version 0; published versions start at 1. */
const DRAFT_VERSION = 0;

function notFound(): never {
  throw new NotFoundError('Template');
}

async function loadTemplate(tenantId: string, id: string, conn: DbLike = db) {
  const [row] = await conn
    .select()
    .from(documentTemplates)
    .where(and(eq(documentTemplates.tenantId, tenantId), eq(documentTemplates.id, id), isNull(documentTemplates.deletedAt)))
    .limit(1);
  return row ?? null;
}

export async function listDocumentTemplates(tenantId: string, query: DocumentTemplateListQuery) {
  const conditions = [eq(documentTemplates.tenantId, tenantId), isNull(documentTemplates.deletedAt)];
  if (query.documentType) conditions.push(eq(documentTemplates.documentType, query.documentType));
  if (query.status) conditions.push(eq(documentTemplates.status, query.status));
  if (!query.includeArchived && !query.status) conditions.push(sql`${documentTemplates.status} <> 'ARCHIVED'`);
  if (query.search) conditions.push(ilike(documentTemplates.name, `%${query.search}%`));

  const offset = (query.page - 1) * query.pageSize;

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: documentTemplates.id,
        documentType: documentTemplates.documentType,
        name: documentTemplates.name,
        description: documentTemplates.description,
        language: documentTemplates.language,
        status: documentTemplates.status,
        isDefault: documentTemplates.isDefault,
        publishedVersionId: documentTemplates.publishedVersionId,
        draftVersionId: documentTemplates.draftVersionId,
        updatedAt: documentTemplates.updatedAt,
        /**
         * Shown in the list so an administrator can see at a glance how far a
         * template has moved.
         *
         * The outer column is written out literally rather than interpolated:
         * this query has no joins, so Drizzle emits the outer table unqualified,
         * and a bare `"id"` inside the subquery binds to the *versions* table's
         * own id — silently counting nothing. Same convention as lead.service.ts.
         */
        publishedVersionNumber: sql<number | null>`(
          select ver.version_number from document_template_versions ver
          where ver.id = "document_templates"."published_version_id"
        )`,
        versionCount: sql<number>`(
          select count(*)::int from document_template_versions ver
          where ver.template_id = "document_templates"."id" and ver.version_number > 0
        )`,
      })
      .from(documentTemplates)
      .where(and(...conditions))
      .orderBy(desc(documentTemplates.isDefault), asc(documentTemplates.documentType), asc(documentTemplates.name))
      .limit(query.pageSize)
      .offset(offset),
    db.select({ total: sql<number>`count(*)::int` }).from(documentTemplates).where(and(...conditions)),
  ]);

  return { items, total: totalRows[0]?.total ?? 0, page: query.page, pageSize: query.pageSize };
}

export async function getDocumentTemplateById(tenantId: string, id: string) {
  const template = await loadTemplate(tenantId, id);
  if (!template) notFound();

  const versions = await db
    .select({
      id: documentTemplateVersions.id,
      versionNumber: documentTemplateVersions.versionNumber,
      status: documentTemplateVersions.status,
      changeNote: documentTemplateVersions.changeNote,
      publishedAt: documentTemplateVersions.publishedAt,
      createdAt: documentTemplateVersions.createdAt,
      updatedAt: documentTemplateVersions.updatedAt,
    })
    .from(documentTemplateVersions)
    .where(eq(documentTemplateVersions.templateId, id))
    .orderBy(desc(documentTemplateVersions.versionNumber));

  const [draft] = template.draftVersionId
    ? await db.select().from(documentTemplateVersions).where(eq(documentTemplateVersions.id, template.draftVersionId)).limit(1)
    : [];

  return {
    ...template,
    /** What the designer edits. */
    draftDefinition: draft?.definition ?? defaultTemplateDefinition(template.documentType as TemplateDocumentType),
    versions,
  };
}

/** The definition to print with: a specific version if asked for, otherwise the published one. */
export async function getTemplateVersionDefinition(tenantId: string, versionId: string) {
  const [row] = await db
    .select()
    .from(documentTemplateVersions)
    .where(and(eq(documentTemplateVersions.tenantId, tenantId), eq(documentTemplateVersions.id, versionId)))
    .limit(1);
  if (!row) notFound();
  return row;
}

export async function createDocumentTemplate(tenantId: string, input: CreateDocumentTemplateInput, userId: string | null) {
  return db.transaction(async (tx) => {
    let definition: TemplateDefinition;

    if (input.definition) {
      definition = input.definition;
    } else if (input.copyFromTemplateId) {
      const source = await loadTemplate(tenantId, input.copyFromTemplateId, tx);
      if (!source) throw new NotFoundError('Template to copy from');
      // Copy whatever that template would print today, falling back to its draft.
      const sourceVersionId = source.publishedVersionId ?? source.draftVersionId;
      const [sourceVersion] = sourceVersionId
        ? await tx.select().from(documentTemplateVersions).where(eq(documentTemplateVersions.id, sourceVersionId)).limit(1)
        : [];
      definition = sourceVersion?.definition ?? defaultTemplateDefinition(input.documentType);
    } else {
      definition = defaultTemplateDefinition(input.documentType);
    }

    const [template] = await tx
      .insert(documentTemplates)
      .values({
        tenantId,
        documentType: input.documentType,
        name: input.name,
        description: input.description ?? null,
        language: input.language ?? 'en',
        status: 'DRAFT',
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();

    const [draft] = await tx
      .insert(documentTemplateVersions)
      .values({
        tenantId,
        templateId: template!.id,
        versionNumber: DRAFT_VERSION,
        status: 'DRAFT',
        definition,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();

    const [updated] = await tx
      .update(documentTemplates)
      .set({ draftVersionId: draft!.id, updatedAt: new Date() })
      .where(eq(documentTemplates.id, template!.id))
      .returning();

    return updated!;
  });
}

export async function updateDocumentTemplate(
  tenantId: string,
  id: string,
  input: UpdateDocumentTemplateInput,
  userId: string | null,
) {
  const existing = await loadTemplate(tenantId, id);
  if (!existing) notFound();

  // A template with no published version has nothing to print, so it cannot be
  // made live by flipping a status field alone.
  if (input.status === 'PUBLISHED' && !existing.publishedVersionId) {
    throw new ConflictError('Publish a version before marking the template as published');
  }

  const [row] = await db
    .update(documentTemplates)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.language !== undefined ? { language: input.language } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(and(eq(documentTemplates.tenantId, tenantId), eq(documentTemplates.id, id)))
    .returning();

  return row!;
}

/** Rewrites the working draft in place. Published versions are never touched. */
export async function saveTemplateDraft(
  tenantId: string,
  id: string,
  definition: TemplateDefinition,
  changeNote: string | null,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const template = await loadTemplate(tenantId, id, tx);
    if (!template) notFound();

    if (template.draftVersionId) {
      const [row] = await tx
        .update(documentTemplateVersions)
        .set({ definition, changeNote, updatedBy: userId, updatedAt: new Date() })
        .where(eq(documentTemplateVersions.id, template.draftVersionId))
        .returning();
      await tx.update(documentTemplates).set({ updatedBy: userId, updatedAt: new Date() }).where(eq(documentTemplates.id, id));
      return row!;
    }

    const [draft] = await tx
      .insert(documentTemplateVersions)
      .values({ tenantId, templateId: id, versionNumber: DRAFT_VERSION, status: 'DRAFT', definition, changeNote, createdBy: userId, updatedBy: userId })
      .returning();
    await tx
      .update(documentTemplates)
      .set({ draftVersionId: draft!.id, updatedBy: userId, updatedAt: new Date() })
      .where(eq(documentTemplates.id, id));
    return draft!;
  });
}

/**
 * Freezes the current draft as the next numbered version (spec §21).
 *
 * The draft row is left in place and keeps editing from where it was, so an
 * administrator can publish and carry on. Documents already stamped with an
 * earlier version keep printing from that version, untouched.
 */
export async function publishTemplateVersion(tenantId: string, id: string, changeNote: string | null, userId: string | null) {
  return db.transaction(async (tx) => {
    // Lock the template so two publishes cannot claim the same version number.
    const [template] = await tx
      .select()
      .from(documentTemplates)
      .where(and(eq(documentTemplates.tenantId, tenantId), eq(documentTemplates.id, id), isNull(documentTemplates.deletedAt)))
      .limit(1)
      .for('update');
    if (!template) notFound();
    if (!template.draftVersionId) throw new ConflictError('This template has no design to publish');

    const [draft] = await tx.select().from(documentTemplateVersions).where(eq(documentTemplateVersions.id, template.draftVersionId)).limit(1);
    if (!draft) throw new ConflictError('This template has no design to publish');

    const highestRows = await tx
      .select({ highest: sql<number>`coalesce(max(${documentTemplateVersions.versionNumber}), 0)` })
      .from(documentTemplateVersions)
      .where(eq(documentTemplateVersions.templateId, id));

    const nextNumber = Number(highestRows[0]?.highest ?? 0) + 1;
    const now = new Date();

    const [published] = await tx
      .insert(documentTemplateVersions)
      .values({
        tenantId,
        templateId: id,
        versionNumber: nextNumber,
        status: 'PUBLISHED',
        definition: draft.definition,
        changeNote: changeNote ?? draft.changeNote,
        publishedAt: now,
        publishedBy: userId,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();

    await tx
      .update(documentTemplates)
      .set({ publishedVersionId: published!.id, status: 'PUBLISHED', updatedBy: userId, updatedAt: now })
      .where(eq(documentTemplates.id, id));

    return published!;
  });
}

/** At most one default per tenant + document type — the partial unique index backs this up. */
export async function setDefaultTemplate(tenantId: string, id: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const template = await loadTemplate(tenantId, id, tx);
    if (!template) notFound();
    if (!template.publishedVersionId) {
      throw new ConflictError('Publish a version before making this the default template');
    }

    await tx
      .update(documentTemplates)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(
        and(
          eq(documentTemplates.tenantId, tenantId),
          eq(documentTemplates.documentType, template.documentType),
          eq(documentTemplates.isDefault, true),
        ),
      );

    const [row] = await tx
      .update(documentTemplates)
      .set({ isDefault: true, updatedBy: userId, updatedAt: new Date() })
      .where(eq(documentTemplates.id, id))
      .returning();

    return row!;
  });
}

/**
 * Soft-deletes a template. Versions are deliberately left behind: a document
 * printed from this template still has to be reproducible after it is retired.
 */
export async function deleteDocumentTemplate(tenantId: string, id: string, userId: string | null) {
  const template = await loadTemplate(tenantId, id);
  if (!template) notFound();
  if (template.isDefault) {
    throw new ConflictError('Make another template the default before deleting this one');
  }

  const [row] = await db
    .update(documentTemplates)
    .set({ deletedAt: new Date(), isDefault: false, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(documentTemplates.tenantId, tenantId), eq(documentTemplates.id, id)))
    .returning();

  return row!;
}

/** The template a new document of this type should print with, if one is set. */
export async function getDefaultTemplate(tenantId: string, documentType: TemplateDocumentType, conn: DbLike = db) {
  const [row] = await conn
    .select()
    .from(documentTemplates)
    .where(
      and(
        eq(documentTemplates.tenantId, tenantId),
        eq(documentTemplates.documentType, documentType),
        eq(documentTemplates.isDefault, true),
        isNull(documentTemplates.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Every template a user may choose from when generating this document type (spec §19). */
export async function listSelectableTemplates(tenantId: string, documentType: TemplateDocumentType) {
  return db
    .select({
      id: documentTemplates.id,
      name: documentTemplates.name,
      description: documentTemplates.description,
      isDefault: documentTemplates.isDefault,
      publishedVersionId: documentTemplates.publishedVersionId,
      /** Literal outer reference — see the note in listDocumentTemplates. */
      publishedVersionNumber: sql<number | null>`(
        select ver.version_number from document_template_versions ver
        where ver.id = "document_templates"."published_version_id"
      )`,
    })
    .from(documentTemplates)
    .where(
      and(
        eq(documentTemplates.tenantId, tenantId),
        eq(documentTemplates.documentType, documentType),
        eq(documentTemplates.status, 'PUBLISHED'),
        isNull(documentTemplates.deletedAt),
      ),
    )
    .orderBy(desc(documentTemplates.isDefault), asc(documentTemplates.name));
}
