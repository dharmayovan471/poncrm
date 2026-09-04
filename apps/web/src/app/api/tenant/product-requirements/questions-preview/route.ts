import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { previewQuestionsForSelection } from '@/server/services/product-requirement.service';
import { ok } from '@/lib/http';

/**
 * Previews the questionnaire for a Product Type / Product selection before a
 * real `productRequirement` row exists — used by the Lead/Opportunity create
 * form, which stages product lines locally and only creates them on submit.
 */
export const GET = withAuth(async (req) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const params = new URL(req.url).searchParams;
  const productTypeId = params.get('productTypeId') ?? undefined;
  const productId = params.get('productId') ?? undefined;
  if (!productTypeId && !productId) return ok([]);
  return ok(await previewQuestionsForSelection(tenantId, { productTypeId, productId }));
}, { actorTypes: ['TENANT_USER'] });
