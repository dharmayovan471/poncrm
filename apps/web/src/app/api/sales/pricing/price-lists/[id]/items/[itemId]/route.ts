import { PERMISSIONS, updatePriceListItemSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deletePriceListItem, updatePriceListItem } from '@/server/services/price-list.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string; itemId: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRICE_LIST_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id, itemId } = await ctx.params;
  const body = updatePriceListItemSchema.parse(await req.json());

  const { before, after } = await updatePriceListItem(tenantId, id, itemId, body, RequestContext.current().userId);
  await audit({ action: 'PRICE_LIST_ITEM_UPDATE', entity: 'PRICE_LIST_ITEM', entityId: itemId, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string; itemId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PRICE_LIST_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id, itemId } = await ctx.params;

  const removed = await deletePriceListItem(tenantId, id, itemId);
  await audit({ action: 'PRICE_LIST_ITEM_DELETE', entity: 'PRICE_LIST_ITEM', entityId: itemId, oldValue: removed });

  return ok({ message: 'Price removed' });
}, { actorTypes: ['TENANT_USER'] });
