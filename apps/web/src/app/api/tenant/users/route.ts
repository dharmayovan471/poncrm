import type { NextRequest } from 'next/server';
import { createTenantUserSchema, PERMISSIONS, tenantUserListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createUser, listUsers } from '@/server/services/user-admin.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.USER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = tenantUserListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listUsers(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.USER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createTenantUserSchema.parse(await req.json());

  const user = await createUser(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'USER_CREATE', entity: 'USER', entityId: user.id, newValue: { email: user.email, roleIds: body.roleIds } });

  return ok(user, 201);
}, { actorTypes: ['TENANT_USER'] });
