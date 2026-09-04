import { PERMISSIONS, updateProductQuestionSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { assertQuestionBelongsToTemplate, deleteProductQuestion, updateProductQuestion } from '@/server/services/product-question.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string; qid: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_QUESTION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id, qid } = await ctx.params;
  const body = updateProductQuestionSchema.parse(await req.json());

  await assertQuestionBelongsToTemplate(tenantId, id, qid);
  const { before, after } = await updateProductQuestion(tenantId, qid, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_QUESTION_UPDATE', entity: 'PRODUCT_QUESTION', entityId: qid, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string; qid: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_QUESTION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id, qid } = await ctx.params;

  await assertQuestionBelongsToTemplate(tenantId, id, qid);
  const removed = await deleteProductQuestion(tenantId, qid, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_QUESTION_DELETE', entity: 'PRODUCT_QUESTION', entityId: qid, oldValue: removed });

  return ok({ message: 'Question removed' });
}, { actorTypes: ['TENANT_USER'] });
