import { PERMISSIONS, updatePriceListSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deletePriceList, getPriceListById, updatePriceList } from '@/server/services/price-list.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRICE_LIST_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getPriceListById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRICE_LIST_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updatePriceListSchema.parse(await req.json());

  const { before, after } = await updatePriceList(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRICE_LIST_UPDATE', entity: 'PRICE_LIST', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRICE_LIST_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deletePriceList(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PRICE_LIST_DELETE', entity: 'PRICE_LIST', entityId: id, oldValue: removed });

  return ok({ message: `Price list ${removed.name} deleted` });
}, { actorTypes: ['TENANT_USER'] });
