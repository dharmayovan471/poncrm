import { PERMISSIONS, setFeasibilitySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { setFeasibility } from '@/server/services/product-requirement.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = setFeasibilitySchema.parse(await req.json());

  const { before, after } = await setFeasibility(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_REQUIREMENT_FEASIBILITY_SET', entity: 'PRODUCT_REQUIREMENT', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
