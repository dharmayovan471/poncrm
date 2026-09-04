import { updateProductSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteProduct, getProductById, updateProduct } from '@/server/services/product.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getProductById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateProductSchema.parse(await req.json());

  const { before, after } = await updateProduct(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_UPDATE', entity: 'PRODUCT', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRODUCT_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteProduct(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_DELETE', entity: 'PRODUCT', entityId: id, oldValue: deleted });

  return ok({ message: `Product ${deleted.productCode} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
