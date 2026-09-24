import type { NextRequest } from 'next/server';
import { applySelfLeaveSchema, PERMISSIONS, selfLeaveQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { applySelfLeave, getSelfLeave } from '@/server/services/self-service.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Balances and requests for a year, which is how an employee thinks about leave. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const { year } = selfLeaveQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await getSelfLeave(tenantId, year ?? new Date().getUTCFullYear()));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Applying for leave.
 *
 * The days are reserved now rather than at approval, so two overlapping
 * requests cannot both be approvable off the same balance.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const body = applySelfLeaveSchema.parse(await req.json());

  const request = await applySelfLeave(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'SELF_LEAVE_APPLY',
    entity: 'LEAVE_REQUEST',
    entityId: request.id,
    newValue: {
      documentNumber: request.documentNumber,
      leaveTypeId: body.leaveTypeId,
      fromDate: body.fromDate,
      toDate: body.toDate,
      totalDays: request.totalDays,
    },
  });

  return ok(request, 201);
}, { actorTypes: ['TENANT_USER'] });
