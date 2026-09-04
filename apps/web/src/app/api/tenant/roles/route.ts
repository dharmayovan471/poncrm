import type { NextRequest } from 'next/server';
import { createRoleSchema, PERMISSIONS, roleListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createRole, listRoles } from '@/server/services/role.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ROLE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = roleListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listRoles(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ROLE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createRoleSchema.parse(await req.json());

  const role = await createRole(tenantId, body);
  await audit({ action: 'ROLE_CREATE', entity: 'ROLE', entityId: role.id, newValue: role });

  return ok(role, 201);
}, { actorTypes: ['TENANT_USER'] });
