import type { NextRequest } from 'next/server';
import { createLeaveRequestSchema, leaveListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createLeaveRequest, listLeaveRequests } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await listLeaveRequests(tenantId, leaveListQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Applies for leave (§33).
 *
 * The days are reserved against the balance immediately, before any approval.
 * Two overlapping applications that each looked affordable alone would
 * otherwise both be approvable and take the balance negative.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_APPLY);
  const tenantId = RequestContext.requireTenantId();
  const body = createLeaveRequestSchema.parse(await req.json());

  const row = await createLeaveRequest(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'LEAVE_APPLY',
    entity: 'LEAVE_REQUEST',
    entityId: row.id,
    newValue: {
      documentNumber: row.documentNumber,
      leaveTypeId: row.leaveTypeId,
      fromDate: row.fromDate,
      toDate: row.toDate,
      totalDays: row.totalDays,
      balanceAtRequest: row.balanceAtRequest,
    },
  });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
