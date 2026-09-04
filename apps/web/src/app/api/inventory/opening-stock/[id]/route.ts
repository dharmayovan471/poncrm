import { updateOpeningStockSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteOpeningStock, getOpeningStockById, updateOpeningStock } from '@/server/services/opening-stock.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getOpeningStockById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPENING_STOCK_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateOpeningStockSchema.parse(await req.json());

  const { before, after } = await updateOpeningStock(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'OPENING_STOCK_UPDATE', entity: 'OPENING_STOCK', entityId: id, oldValue: before, newValue: after });

  return ok(await getOpeningStockById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPENING_STOCK_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteOpeningStock(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'OPENING_STOCK_DELETE', entity: 'OPENING_STOCK', entityId: id, oldValue: deleted });

  return ok({ message: `Opening stock ${deleted.openingNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
