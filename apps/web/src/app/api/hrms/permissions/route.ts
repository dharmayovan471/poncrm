import type { NextRequest } from 'next/server';
import { createPermissionSchema, hrRequestListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createPermission, listPermissions } from '@/server/services/attendance-request.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PERMISSION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await listPermissions(tenantId, hrRequestListQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Raises a short permission — time off inside a shift.
 *
 * The monthly allowance is checked here rather than at approval, so somebody
 * who is out of permissions is told now instead of after their manager has
 * already agreed.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PERMISSION_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createPermissionSchema.parse(await req.json());

  const row = await createPermission(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'PERMISSION_CREATE',
    entity: 'PERMISSION_REQUEST',
    entityId: row.id,
    newValue: { documentNumber: row.documentNumber, permissionDate: row.permissionDate, minutes: row.minutes },
  });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
