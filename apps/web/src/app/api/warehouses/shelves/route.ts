import type { NextRequest } from 'next/server';
import { createShelfSchema, PERMISSIONS, shelfListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createShelf, listShelves } from '@/server/services/warehouse-location.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = shelfListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listShelves(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createShelfSchema.parse(await req.json());

  const shelf = await createShelf(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'SHELF_CREATE', entity: 'SHELF', entityId: shelf.id, newValue: shelf });

  return ok(shelf, 201);
}, { actorTypes: ['TENANT_USER'] });
