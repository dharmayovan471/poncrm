import { decideLeaveSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelLeaveRequest, decideLeaveRequest, getLeaveRequest } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getLeaveRequest(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

/** Approving spends the reserved days and marks the register. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAVE_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideLeaveSchema.parse(await req.json());

  const row = await decideLeaveRequest(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: `LEAVE_${body.decision}`,
    entity: 'LEAVE_REQUEST',
    entityId: id,
    newValue: {
      documentNumber: row.documentNumber,
      decision: body.decision,
      totalDays: row.totalDays,
      daysApplied: row.daysApplied,
      remarks: body.decisionRemarks,
    },
  });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });

/** Withdraws an undecided request and releases its reservation. */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAVE_APPLY);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const row = await cancelLeaveRequest(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'LEAVE_CANCEL', entity: 'LEAVE_REQUEST', entityId: id, newValue: { documentNumber: row.documentNumber } });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
