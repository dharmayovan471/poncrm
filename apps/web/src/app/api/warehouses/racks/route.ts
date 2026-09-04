import type { NextRequest } from 'next/server';
import { createRackSchema, PERMISSIONS, rackListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createRack, listRacks } from '@/server/services/warehouse-location.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = rackListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listRacks(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createRackSchema.parse(await req.json());

  const rack = await createRack(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'RACK_CREATE', entity: 'RACK', entityId: rack.id, newValue: rack });

  return ok(rack, 201);
}, { actorTypes: ['TENANT_USER'] });
