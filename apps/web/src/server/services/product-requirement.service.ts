import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { CreateProductRequirementInput, SaveAnswersInput, SetFeasibilityInput, UpdateProductRequirementInput } from '@pon/shared';
import { attachments, db, leads, opportunities, productQuestions, productRequirementAnswers, productRequirements, productTypes, products, uoms } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { activeTemplateForProduct, activeTemplateForProductType } from './product-question-template.service';

function notDeleted() {
  return isNull(productRequirements.deletedAt);
}

function selectRequirements() {
  return db
    .select({
      requirement: productRequirements,
      productTypeName: productTypes.name,
      productName: products.productName,
      productCode: products.productCode,
      /** The product's own SKU / Case Model No. — shown alongside Product / MPN No. in the Business Requirement display, auto-loaded rather than manually selected. */
      productSku: products.sku,
      uomName: uoms.name,
    })
    .from(productRequirements)
    .leftJoin(productTypes, eq(productTypes.id, productRequirements.productTypeId))
    .leftJoin(products, eq(products.id, productRequirements.productId))
    .leftJoin(uoms, eq(uoms.id, productRequirements.uomId));
}

function flatten(rows: Awaited<ReturnType<ReturnType<typeof selectRequirements>['where']>>) {
  return rows.map(({ requirement, productTypeName, productName, productCode, productSku, uomName }) => ({
    ...requirement,
    productTypeName,
    productName,
    productCode,
    productSku,
    uomName,
  }));
}

/** Rejects a lead/opportunity id that belongs to another tenant, does not exist, or was deleted. */
async function assertParentBelongsToTenant(tenantId: string, input: { leadId?: string; opportunityId?: string }) {
  if (input.leadId) {
    const row = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), eq(leads.tenantId, tenantId), isNull(leads.deletedAt)) });
    if (!row) throw new ConflictError('That lead does not exist');
  }
  if (input.opportunityId) {
    const row = await db.query.opportunities.findFirst({
      where: and(eq(opportunities.id, input.opportunityId), eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)),
    });
    if (!row) throw new ConflictError('That opportunity does not exist');
  }
}

async function assertProductTypeBelongsToTenant(tenantId: string, productTypeId: string) {
  const row = await db.query.productTypes.findFirst({ where: and(eq(productTypes.id, productTypeId), eq(productTypes.tenantId, tenantId), isNull(productTypes.deletedAt)) });
  if (!row) throw new ConflictError('That product type does not exist');
}

/** Fetches the product row (tenant-scoped) rather than just asserting existence — callers need its `crmProductTypeId` for the type-auto-fill rule. */
async function getProductRowInTenant(tenantId: string, productId: string) {
  const row = await db.query.products.findFirst({ where: and(eq(products.id, productId), eq(products.tenantId, tenantId), isNull(products.deletedAt)) });
  if (!row) throw new ConflictError('That product does not exist');
  return row;
}

export async function listProductRequirements(tenantId: string, parent: { leadId?: string; opportunityId?: string }) {
  const where = parent.leadId
    ? and(eq(productRequirements.tenantId, tenantId), eq(productRequirements.leadId, parent.leadId), notDeleted())
    : and(eq(productRequirements.tenantId, tenantId), eq(productRequirements.opportunityId, parent.opportunityId!), notDeleted());

  const rows = await selectRequirements().where(where).orderBy(asc(productRequirements.createdAt));
  return flatten(rows);
}

export async function getProductRequirementById(tenantId: string, id: string) {
  const rows = await selectRequirements()
    .where(and(eq(productRequirements.id, id), eq(productRequirements.tenantId, tenantId), notDeleted()))
    .limit(1);
  const row = flatten(rows)[0];
  if (!row) throw new NotFoundError('Product requirement');
  return row;
}

export async function createProductRequirement(tenantId: string, input: CreateProductRequirementInput, createdBy: string) {
  await assertParentBelongsToTenant(tenantId, input);
  if (input.productTypeId) await assertProductTypeBelongsToTenant(tenantId, input.productTypeId);

  // Auto-fill the type from the product's own classification, but only when
  // the caller didn't explicitly choose one — a deliberate cross-tier pairing
  // (e.g. a Service-classified product answered under Software questions) is
  // never overridden, and the two are never required to agree.
  let productTypeId = input.productTypeId;
  if (input.productId) {
    const product = await getProductRowInTenant(tenantId, input.productId);
    if (!productTypeId) productTypeId = product.crmProductTypeId ?? undefined;
  }

  const [row] = await db
    .insert(productRequirements)
    .values({
      tenantId,
      leadId: input.leadId,
      opportunityId: input.opportunityId,
      productTypeId,
      productId: input.productId,
      quantity: input.quantity?.toString(),
      estimatedUnitPrice: input.estimatedUnitPrice?.toString(),
      uomId: input.uomId,
      description: input.description,
      requirementDate: input.requirementDate,
      remarks: input.remarks,
      createdBy,
    })
    .returning();
  if (!row) throw new ConflictError('Failed to add the product');
  return getProductRequirementById(tenantId, row.id);
}

export async function updateProductRequirement(tenantId: string, id: string, input: UpdateProductRequirementInput, updatedBy: string) {
  const existing = await getProductRequirementById(tenantId, id);
  if (input.productTypeId) await assertProductTypeBelongsToTenant(tenantId, input.productTypeId);

  // Same auto-fill-once rule as create — this is the "Add Product if
  // required" step: a line created with only a Product Type now gets a
  // specific Product attached, and its type snapshot is filled in if it
  // wasn't already set (never overwritten).
  let productTypeId = input.productTypeId;
  if (input.productId && !productTypeId && !existing.productTypeId) {
    const product = await getProductRowInTenant(tenantId, input.productId);
    productTypeId = product.crmProductTypeId ?? undefined;
  }

  await db
    .update(productRequirements)
    .set({
      productTypeId,
      productId: input.productId,
      quantity: input.quantity !== undefined ? input.quantity.toString() : undefined,
      estimatedUnitPrice: input.estimatedUnitPrice !== undefined ? input.estimatedUnitPrice.toString() : undefined,
      uomId: input.uomId,
      description: input.description,
      requirementDate: input.requirementDate,
      remarks: input.remarks,
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(productRequirements.id, id), eq(productRequirements.tenantId, tenantId)));
  return { before: existing, after: await getProductRequirementById(tenantId, id) };
}

export async function deleteProductRequirement(tenantId: string, id: string, updatedBy: string) {
  const existing = await getProductRequirementById(tenantId, id);
  await db
    .update(productRequirements)
    .set({ deletedAt: new Date(), updatedBy, updatedAt: new Date() })
    .where(and(eq(productRequirements.id, id), eq(productRequirements.tenantId, tenantId)));
  return existing;
}

export type QuestionTier = 'PRODUCT_TYPE' | 'PRODUCT';

/**
 * The questionnaire for one requirement line, resolved additively across
 * both tiers: the generic Product-Type-level questions (if a type is known,
 * explicitly or via the attached product's own classification) PLUS the
 * specific Product-level questions (if a product is attached) — both shown
 * together, type-tier first, each in its own `displayOrder`. Backs both
 * answering and feasibility-gating.
 */
async function listActiveQuestionsForRequirement(tenantId: string, line: { productTypeId: string | null; productId: string | null }) {
  let effectiveTypeId = line.productTypeId ?? undefined;
  if (!effectiveTypeId && line.productId) {
    const product = await db.query.products.findFirst({ where: and(eq(products.id, line.productId), eq(products.tenantId, tenantId)) });
    effectiveTypeId = product?.crmProductTypeId ?? undefined;
  }

  const [typeTemplate, productTemplate] = await Promise.all([
    effectiveTypeId ? activeTemplateForProductType(tenantId, effectiveTypeId) : Promise.resolve(undefined),
    line.productId ? activeTemplateForProduct(tenantId, line.productId) : Promise.resolve(undefined),
  ]);

  const tierByTemplateId = new Map<string, { tier: QuestionTier; templateName: string }>();
  if (typeTemplate) tierByTemplateId.set(typeTemplate.id, { tier: 'PRODUCT_TYPE', templateName: typeTemplate.templateName });
  if (productTemplate) tierByTemplateId.set(productTemplate.id, { tier: 'PRODUCT', templateName: productTemplate.templateName });
  if (tierByTemplateId.size === 0) return [];

  const rows = await db.query.productQuestions.findMany({
    where: and(eq(productQuestions.tenantId, tenantId), inArray(productQuestions.templateId, [...tierByTemplateId.keys()]), eq(productQuestions.isActive, true), isNull(productQuestions.deletedAt)),
  });

  return rows
    .map((q) => ({ ...q, ...tierByTemplateId.get(q.templateId)! }))
    .sort((a, b) => (a.tier === b.tier ? a.displayOrder - b.displayOrder : a.tier === 'PRODUCT_TYPE' ? -1 : 1));
}

/** Frontend-facing: the questionnaire for a requirement line, tenant + existence checked. */
export async function listQuestionsForRequirement(tenantId: string, productRequirementId: string) {
  const requirement = await getProductRequirementById(tenantId, productRequirementId);
  return listActiveQuestionsForRequirement(tenantId, requirement);
}

/**
 * Same resolution as `listQuestionsForRequirement`, but callable before a
 * `productRequirement` row exists — the Lead/Opportunity create form stages
 * product lines locally and only creates the real row on final submit, so it
 * needs a way to preview a line's questionnaire from a bare productTypeId /
 * productId pair. `listActiveQuestionsForRequirement` is already tenant-safe
 * (both template lookups filter on `tenantId`), so an id that doesn't belong
 * to this tenant just resolves to no template rather than leaking anything.
 */
export async function previewQuestionsForSelection(tenantId: string, selection: { productTypeId?: string; productId?: string }) {
  return listActiveQuestionsForRequirement(tenantId, { productTypeId: selection.productTypeId ?? null, productId: selection.productId ?? null });
}

export async function listAnswers(tenantId: string, productRequirementId: string) {
  await getProductRequirementById(tenantId, productRequirementId); // tenant + existence check
  return db.query.productRequirementAnswers.findMany({
    where: and(eq(productRequirementAnswers.tenantId, tenantId), eq(productRequirementAnswers.productRequirementId, productRequirementId)),
  });
}

/**
 * Saves a batch of answers, re-validating each value against the question's
 * *actual stored type* — never trusting the client's claim of what shape a
 * value is. Upserts per question (draft answers are editable, not history).
 */
export async function saveAnswers(tenantId: string, productRequirementId: string, input: SaveAnswersInput, updatedBy: string) {
  const requirement = await getProductRequirementById(tenantId, productRequirementId);
  const questions = await listActiveQuestionsForRequirement(tenantId, requirement);
  const questionById = new Map(questions.map((q) => [q.id, q]));

  for (const answer of input.answers) {
    const question = questionById.get(answer.questionId);
    if (!question) throw new ConflictError("That question is not part of this requirement's questionnaire");

    const values = {
      valueText: null as string | null,
      valueNumber: null as string | null,
      valueDate: null as string | null,
      valueTimestamp: null as Date | null,
      valueJson: null as unknown,
    };
    switch (question.questionType) {
      case 'TEXT':
      case 'TEXTAREA':
      case 'DROPDOWN':
      case 'RADIO':
        if (typeof answer.value !== 'string') throw new ConflictError(`"${question.question}" expects a text value`);
        values.valueText = answer.value;
        break;
      case 'YES_NO':
        if (typeof answer.value !== 'boolean') throw new ConflictError(`"${question.question}" expects yes/no`);
        values.valueText = answer.value ? 'YES' : 'NO';
        break;
      case 'NUMBER':
      case 'DECIMAL':
        if (typeof answer.value !== 'number') throw new ConflictError(`"${question.question}" expects a number`);
        values.valueNumber = answer.value.toString();
        break;
      case 'DATE':
        if (typeof answer.value !== 'string') throw new ConflictError(`"${question.question}" expects a date`);
        values.valueDate = answer.value;
        break;
      case 'DATETIME':
        if (typeof answer.value !== 'string') throw new ConflictError(`"${question.question}" expects a date and time`);
        values.valueTimestamp = new Date(answer.value);
        break;
      case 'MULTISELECT':
        if (!Array.isArray(answer.value)) throw new ConflictError(`"${question.question}" expects a list of choices`);
        values.valueJson = answer.value;
        break;
      case 'FILE_UPLOAD':
        // The value itself is the uploaded file(s), tracked in `attachments`
        // with scope=QUESTION_ANSWER against this answer row — this row just
        // needs to exist so a file has somewhere to attach to.
        break;
    }

    const existing = await db.query.productRequirementAnswers.findFirst({
      where: and(eq(productRequirementAnswers.tenantId, tenantId), eq(productRequirementAnswers.productRequirementId, productRequirementId), eq(productRequirementAnswers.questionId, answer.questionId)),
    });
    if (existing) {
      await db
        .update(productRequirementAnswers)
        .set({ ...values, updatedBy, updatedAt: new Date() })
        .where(eq(productRequirementAnswers.id, existing.id));
    } else {
      await db.insert(productRequirementAnswers).values({ tenantId, productRequirementId, questionId: answer.questionId, ...values, createdBy: updatedBy });
    }
  }

  return listAnswers(tenantId, productRequirementId);
}

/** Which of the given (required, FILE_UPLOAD) question ids have at least one non-deleted file attached to their answer row. */
async function questionIdsWithAnAttachedFile(
  tenantId: string,
  answerByQuestionId: Map<string, { id: string; questionId: string }>,
  fileQuestionIds: string[],
): Promise<Set<string>> {
  const answerIds = fileQuestionIds.map((qid) => answerByQuestionId.get(qid)?.id).filter((id): id is string => !!id);
  if (answerIds.length === 0) return new Set();

  const files = await db.query.attachments.findMany({
    where: and(eq(attachments.tenantId, tenantId), eq(attachments.scope, 'QUESTION_ANSWER'), inArray(attachments.answerId, answerIds), isNull(attachments.deletedAt)),
  });
  const answeredAnswerIds = new Set(files.map((f) => f.answerId));
  return new Set(fileQuestionIds.filter((qid) => {
    const answerId = answerByQuestionId.get(qid)?.id;
    return answerId ? answeredAnswerIds.has(answerId) : false;
  }));
}

const STATUSES_REQUIRING_COMPLETE_ANSWERS = ['FEASIBLE', 'PARTIALLY_FEASIBLE', 'NOT_FEASIBLE', 'APPROVED'] as const;

export async function setFeasibility(tenantId: string, productRequirementId: string, input: SetFeasibilityInput, updatedBy: string) {
  const existing = await getProductRequirementById(tenantId, productRequirementId);

  if ((STATUSES_REQUIRING_COMPLETE_ANSWERS as readonly string[]).includes(input.feasibilityStatus)) {
    const questions = await listActiveQuestionsForRequirement(tenantId, existing);
    const required = questions.filter((q) => q.isRequired);
    if (required.length > 0) {
      const answers = await listAnswers(tenantId, productRequirementId);
      const answerByQuestionId = new Map(answers.map((a) => [a.questionId, a]));

      // FILE_UPLOAD is "answered" by having an attached file against that
      // answer row, not by any value column — checked separately below.
      const fileQuestionIds = required.filter((q) => q.questionType === 'FILE_UPLOAD').map((q) => q.id);
      const answeredFileQuestionIds = fileQuestionIds.length > 0 ? await questionIdsWithAnAttachedFile(tenantId, answerByQuestionId, fileQuestionIds) : new Set<string>();

      const missing = required.filter((q) => {
        if (q.questionType === 'FILE_UPLOAD') return !answeredFileQuestionIds.has(q.id);
        const answer = answerByQuestionId.get(q.id);
        return !answer || (answer.valueText === null && answer.valueNumber === null && answer.valueDate === null && answer.valueTimestamp === null && answer.valueJson === null);
      });
      if (missing.length > 0) {
        throw new ConflictError(`Answer the required question(s) first: ${missing.map((q) => q.question).join(', ')}`);
      }
    }
  }

  await db
    .update(productRequirements)
    .set({ feasibilityStatus: input.feasibilityStatus, feasibilityNotes: input.feasibilityNotes, updatedBy, updatedAt: new Date() })
    .where(and(eq(productRequirements.id, productRequirementId), eq(productRequirements.tenantId, tenantId)));

  return { before: existing, after: await getProductRequirementById(tenantId, productRequirementId) };
}
