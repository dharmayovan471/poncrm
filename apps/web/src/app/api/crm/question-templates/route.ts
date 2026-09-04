import type { NextRequest } from 'next/server';
import { createProductQuestionTemplateSchema, PERMISSIONS, productQuestionTemplateListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createProductQuestionTemplate, listProductQuestionTemplates } from '@/server/services/product-question-template.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = productQuestionTemplateListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listProductQuestionTemplates(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createProductQuestionTemplateSchema.parse(await req.json());

  const template = await createProductQuestionTemplate(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_QUESTION_TEMPLATE_CREATE', entity: 'PRODUCT_QUESTION_TEMPLATE', entityId: template.id, newValue: template });

  return ok(template, 201);
}, { actorTypes: ['TENANT_USER'] });
