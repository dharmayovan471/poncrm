import type { NextRequest } from 'next/server';
import { createZoneSchema, PERMISSIONS, zoneListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createZone, listZones } from '@/server/services/warehouse-location.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = zoneListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listZones(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createZoneSchema.parse(await req.json());

  const zone = await createZone(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'ZONE_CREATE', entity: 'ZONE', entityId: zone.id, newValue: zone });

  return ok(zone, 201);
}, { actorTypes: ['TENANT_USER'] });
