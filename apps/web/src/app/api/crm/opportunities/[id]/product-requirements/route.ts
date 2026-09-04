import { createProductRequirementSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createProductRequirement, listProductRequirements } from '@/server/services/product-requirement.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listProductRequirements(tenantId, { opportunityId: id }));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createProductRequirementSchema.parse({ ...(await req.json()), opportunityId: id });

  const requirement = await createProductRequirement(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_REQUIREMENT_CREATE', entity: 'PRODUCT_REQUIREMENT', entityId: requirement.id, newValue: requirement });

  return ok(requirement, 201);
}, { actorTypes: ['TENANT_USER'] });
