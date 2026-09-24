import { PERMISSIONS, updateCustomerSpecialPriceSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  deleteCustomerSpecialPrice,
  getCustomerSpecialPriceById,
  updateCustomerSpecialPrice,
} from '@/server/services/price-list.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_PRICE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getCustomerSpecialPriceById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_PRICE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateCustomerSpecialPriceSchema.parse(await req.json());

  const { before, after } = await updateCustomerSpecialPrice(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_PRICE_UPDATE', entity: 'CUSTOMER_SPECIAL_PRICE', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_PRICE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteCustomerSpecialPrice(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_PRICE_DELETE', entity: 'CUSTOMER_SPECIAL_PRICE', entityId: id, oldValue: removed });

  return ok({ message: `Price for ${removed.customerName} withdrawn` });
}, { actorTypes: ['TENANT_USER'] });
