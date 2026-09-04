import type { NextRequest } from 'next/server';
import { createVehicleSchema, PERMISSIONS, setupMasterListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createVehicle, listVehicles } from '@/server/services/setup-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOGISTICS_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = setupMasterListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listVehicles(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOGISTICS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createVehicleSchema.parse(await req.json());

  const row = await createVehicle(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'VEHICLE_CREATE', entity: 'VEHICLE', entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
