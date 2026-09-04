import { assignWarehouseScopeSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { assignUserWarehouseScope, getUserWarehouseScope } from '@/server/services/warehouse-scope.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ userId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.WAREHOUSE_ACCESS_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { userId } = await ctx.params;
  return ok(await getUserWarehouseScope(tenantId, userId));
}, { actorTypes: ['TENANT_USER'] });

export const PUT = withAuth<{ userId: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.WAREHOUSE_ACCESS_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { userId } = await ctx.params;
  const body = assignWarehouseScopeSchema.parse(await req.json());

  const after = await assignUserWarehouseScope(tenantId, userId, body, RequestContext.current().userId);
  await audit({ action: 'WAREHOUSE_ACCESS_ASSIGN', entity: 'USER', entityId: userId, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
