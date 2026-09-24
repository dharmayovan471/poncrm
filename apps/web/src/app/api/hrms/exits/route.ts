import type { NextRequest } from 'next/server';
import { createExitSchema, exitListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createExit, listExits } from '@/server/services/exit.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.EXIT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await listExits(tenantId, exitListQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Records a resignation or termination (§42).
 *
 * Nothing is settled here. The exit only fixes the dates and the clearance
 * list; the money follows once the departments have signed off.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.EXIT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createExitSchema.parse(await req.json());

  const exit = await createExit(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'EXIT_CREATE',
    entity: 'EMPLOYEE_EXIT',
    entityId: exit.id,
    newValue: {
      employeeId: exit.employeeId,
      noticeDate: exit.noticeDate,
      lastWorkingDate: exit.lastWorkingDate,
      noticeDaysRequired: exit.noticeDaysRequired,
      noticeDaysServed: exit.noticeDaysServed,
      clearanceDepartments: body.clearanceDepartments,
    },
  });

  return ok(exit, 201);
}, { actorTypes: ['TENANT_USER'] });
