import { and, asc, eq, isNull } from 'drizzle-orm';
import type { CreateProductQuestionInput, UpdateProductQuestionInput } from '@pon/shared';
import { db, productQuestionTemplates, productQuestions } from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';
import { activeTemplateForProduct, ensureDefaultProductTemplate } from './product-question-template.service';

function notDeleted() {
  return isNull(productQuestions.deletedAt);
}

async function assertTemplateBelongsToTenant(tenantId: string, templateId: string) {
  const row = await db.query.productQuestionTemplates.findFirst({
    where: and(eq(productQuestionTemplates.id, templateId), eq(productQuestionTemplates.tenantId, tenantId), isNull(productQuestionTemplates.deletedAt)),
  });
  if (!row) throw new NotFoundError('Question template');
}

export async function listQuestionsByTemplate(tenantId: string, templateId: string) {
  await assertTemplateBelongsToTenant(tenantId, templateId);
  return db.query.productQuestions.findMany({
    where: and(eq(productQuestions.tenantId, tenantId), eq(productQuestions.templateId, templateId), notDeleted()),
    orderBy: asc(productQuestions.displayOrder),
  });
}

/** Questions on a product's active product-level template — `[]` if none exists yet. Never auto-creates on a read. */
export async function listProductQuestions(tenantId: string, productId: string) {
  const template = await activeTemplateForProduct(tenantId, productId);
  if (!template) return [];
  return db.query.productQuestions.findMany({
    where: and(eq(productQuestions.tenantId, tenantId), eq(productQuestions.templateId, template.id), notDeleted()),
    orderBy: asc(productQuestions.displayOrder),
  });
}

export async function getProductQuestionById(tenantId: string, id: string) {
  const row = await db.query.productQuestions.findFirst({ where: and(eq(productQuestions.id, id), eq(productQuestions.tenantId, tenantId), notDeleted()) });
  if (!row) throw new NotFoundError('Question');
  return row;
}

/** Confirms `questionId` belongs to `productId`'s own product-level template — guards the nested `[id]/questions/[qid]` route against a question id from elsewhere. */
export async function assertQuestionBelongsToProduct(tenantId: string, productId: string, questionId: string) {
  const question = await getProductQuestionById(tenantId, questionId);
  const template = await db.query.productQuestionTemplates.findFirst({ where: and(eq(productQuestionTemplates.id, question.templateId), eq(productQuestionTemplates.tenantId, tenantId)) });
  if (!template || template.productId !== productId) throw new NotFoundError('Question');
}

/** Confirms `questionId` belongs to the given template — guards the nested `question-templates/[id]/questions/[qid]` route against a question id from elsewhere. */
export async function assertQuestionBelongsToTemplate(tenantId: string, templateId: string, questionId: string) {
  const question = await getProductQuestionById(tenantId, questionId);
  if (question.templateId !== templateId) throw new NotFoundError('Question');
}

export async function createProductQuestion(tenantId: string, templateId: string, input: CreateProductQuestionInput, createdBy: string) {
  await assertTemplateBelongsToTenant(tenantId, templateId);
  try {
    const [row] = await db
      .insert(productQuestions)
      .values({
        tenantId,
        templateId,
        questionCode: input.questionCode,
        question: input.question,
        questionType: input.questionType,
        options: input.options,
        fileConfig: input.fileConfig,
        placeholder: input.placeholder,
        helpText: input.helpText,
        isRequired: input.isRequired,
        displayOrder: input.displayOrder,
        isActive: input.isActive,
        createdBy,
      })
      .returning();
    if (!row) throw new ConflictError('Failed to create the question');
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Question code "${input.questionCode}" is already used in this template`);
    throw error;
  }
}

/** Purchase's inline "Essential Questions" entry point — no template concept in that UI, so one is transparently provisioned behind the scenes. */
export async function createProductQuestionForProduct(tenantId: string, productId: string, input: CreateProductQuestionInput, createdBy: string) {
  const template = await ensureDefaultProductTemplate(tenantId, productId, createdBy);
  return createProductQuestion(tenantId, template.id, input, createdBy);
}

export async function updateProductQuestion(tenantId: string, id: string, input: UpdateProductQuestionInput, updatedBy: string) {
  const existing = await getProductQuestionById(tenantId, id);
  const [row] = await db
    .update(productQuestions)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(productQuestions.id, id), eq(productQuestions.tenantId, tenantId)))
    .returning();
  return { before: existing, after: row! };
}

export async function deleteProductQuestion(tenantId: string, id: string, updatedBy: string) {
  const existing = await getProductQuestionById(tenantId, id);
  await db
    .update(productQuestions)
    .set({ deletedAt: new Date(), updatedBy, updatedAt: new Date() })
    .where(and(eq(productQuestions.id, id), eq(productQuestions.tenantId, tenantId)));
  return existing;
}
