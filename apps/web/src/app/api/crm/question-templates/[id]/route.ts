import { PERMISSIONS, updateProductQuestionTemplateSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteProductQuestionTemplate, getProductQuestionTemplateById, updateProductQuestionTemplate } from '@/server/services/product-question-template.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getProductQuestionTemplateById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateProductQuestionTemplateSchema.parse(await req.json());

  const { before, after } = await updateProductQuestionTemplate(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_QUESTION_TEMPLATE_UPDATE', entity: 'PRODUCT_QUESTION_TEMPLATE', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteProductQuestionTemplate(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_QUESTION_TEMPLATE_DELETE', entity: 'PRODUCT_QUESTION_TEMPLATE', entityId: id, oldValue: removed });

  return ok({ message: 'Question template removed' });
}, { actorTypes: ['TENANT_USER'] });
