import { PERMISSIONS, updateProductRequirementSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteProductRequirement, getProductRequirementById, updateProductRequirement } from '@/server/services/product-requirement.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getProductRequirementById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateProductRequirementSchema.parse(await req.json());

  const { before, after } = await updateProductRequirement(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_REQUIREMENT_UPDATE', entity: 'PRODUCT_REQUIREMENT', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_REQUIREMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteProductRequirement(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_REQUIREMENT_DELETE', entity: 'PRODUCT_REQUIREMENT', entityId: id, oldValue: removed });

  return ok({ message: `${removed.productName ?? 'Product'} removed` });
}, { actorTypes: ['TENANT_USER'] });
