import { createProductQuestionSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createProductQuestionForProduct, listProductQuestions } from '@/server/services/product-question.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listProductQuestions(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_QUESTION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createProductQuestionSchema.parse(await req.json());

  const question = await createProductQuestionForProduct(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_QUESTION_CREATE', entity: 'PRODUCT_QUESTION', entityId: question.id, newValue: question });

  return ok(question, 201);
}, { actorTypes: ['TENANT_USER'] });
