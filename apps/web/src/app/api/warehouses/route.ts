import type { NextRequest } from 'next/server';
import { createWarehouseSchema, warehouseListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createWarehouse, listWarehouses } from '@/server/services/warehouse.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.WAREHOUSE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = warehouseListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listWarehouses(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.WAREHOUSE_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createWarehouseSchema.parse(await req.json());

  const warehouse = await createWarehouse(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'WAREHOUSE_CREATE', entity: 'WAREHOUSE', entityId: warehouse.id, newValue: warehouse });

  return ok(warehouse, 201);
}, { actorTypes: ['TENANT_USER'] });
