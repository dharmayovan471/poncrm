import { createPriceListItemSchema, PERMISSIONS, priceListItemListQuerySchema, savePriceListItemsSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { addPriceListItem, listPriceListItems, savePriceListItems } from '@/server/services/price-list.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRICE_LIST_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const { searchParams } = new URL(req.url);
  const query = priceListItemListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listPriceListItems(tenantId, id, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRICE_LIST_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createPriceListItemSchema.parse(await req.json());

  const item = await addPriceListItem(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRICE_LIST_ITEM_CREATE', entity: 'PRICE_LIST_ITEM', entityId: item.id, newValue: item });

  return ok(item, 201);
}, { actorTypes: ['TENANT_USER'] });

/**
 * Replaces every rate on the list in one transaction — what the grid submits
 * after a bulk edit. PUT rather than PATCH because the body is the list's
 * complete set of rates, not a delta.
 */
export const PUT = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PRICE_LIST_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = savePriceListItemsSchema.parse(await req.json());

  const result = await savePriceListItems(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PRICE_LIST_ITEMS_REPLACE', entity: 'PRICE_LIST', entityId: id, newValue: result });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
