import type { NextRequest } from 'next/server';
import { binListQuerySchema, createBinSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createBin, listBins } from '@/server/services/warehouse-location.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = binListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listBins(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createBinSchema.parse(await req.json());

  const bin = await createBin(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'BIN_CREATE', entity: 'BIN', entityId: bin.id, newValue: bin });

  return ok(bin, 201);
}, { actorTypes: ['TENANT_USER'] });
