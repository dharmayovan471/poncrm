import { PERMISSIONS, saveAnswersSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listAnswers, saveAnswers } from '@/server/services/product-requirement.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listAnswers(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PUT = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = saveAnswersSchema.parse(await req.json());

  const answers = await saveAnswers(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_REQUIREMENT_ANSWERS_SAVE', entity: 'PRODUCT_REQUIREMENT', entityId: id, newValue: { count: answers.length } });

  return ok(answers);
}, { actorTypes: ['TENANT_USER'] });
