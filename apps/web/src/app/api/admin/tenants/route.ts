import type { NextRequest } from 'next/server';
import { createTenantSchema, tenantListQuerySchema } from '@pon/shared';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createTenant, listTenants } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.TENANT_VIEW);
  const { searchParams } = new URL(req.url);
  const query = tenantListQuerySchema.parse(Object.fromEntries(searchParams));
  const result = await listTenants(query);
  return ok(result);
}, { actorTypes: ['SUPER_ADMIN'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.TENANT_CREATE);
  const body = createTenantSchema.parse(await req.json());
  const store = RequestContext.current();

  const tenant = await createTenant(body, store.userId);
  await audit({ action: 'TENANT_CREATE', entity: 'TENANT', entityId: tenant.id, newValue: tenant });

  return ok(tenant, 201);
}, { actorTypes: ['SUPER_ADMIN'] });
