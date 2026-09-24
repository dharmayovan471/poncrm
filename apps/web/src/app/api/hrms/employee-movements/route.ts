import type { NextRequest } from 'next/server';
import { createEmployeeMovementSchema, employeeMovementListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createEmployeeMovement, listEmployeeMovements } from '@/server/services/employee-movement.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.EMPLOYEE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = employeeMovementListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listEmployeeMovements(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.EMPLOYEE_MOVEMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createEmployeeMovementSchema.parse(await req.json());

  const movement = await createEmployeeMovement(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_MOVEMENT_CREATE', entity: 'EMPLOYEE_MOVEMENT', entityId: movement.id, newValue: movement });

  return ok(movement, 201);
}, { actorTypes: ['TENANT_USER'] });
