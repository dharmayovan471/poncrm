import { updateAdjustmentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteAdjustment, getAdjustmentById, updateAdjustment } from '@/server/services/stock-adjustment.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getAdjustmentById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_ADJUST);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateAdjustmentSchema.parse(await req.json());

  const { before, after } = await updateAdjustment(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'STOCK_ADJUSTMENT_UPDATE', entity: 'STOCK_ADJUSTMENT', entityId: id, oldValue: before, newValue: after });

  return ok(await getAdjustmentById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.STOCK_ADJUST);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteAdjustment(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'STOCK_ADJUSTMENT_DELETE', entity: 'STOCK_ADJUSTMENT', entityId: id, oldValue: deleted });

  return ok({ message: `Adjustment ${deleted.adjustmentNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
