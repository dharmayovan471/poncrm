import { PERMISSIONS, updateExitSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelExit, getExit, updateExit } from '@/server/services/exit.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** The exit with its clearance list and whatever settlement is live against it. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EXIT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getExit(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Changes the dates or the notice terms.
 *
 * Refused once the exit is settled: the settlement was computed from these
 * figures, and moving them afterwards would leave the two disagreeing.
 */
export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EXIT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateExitSchema.parse(await req.json());

  const before = await getExit(tenantId, id);
  const exit = await updateExit(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'EXIT_UPDATE',
    entity: 'EMPLOYEE_EXIT',
    entityId: id,
    oldValue: {
      lastWorkingDate: before.lastWorkingDate,
      noticeDaysRequired: before.noticeDaysRequired,
      noticeShortfallWaived: before.noticeShortfallWaived,
    },
    newValue: {
      lastWorkingDate: exit.lastWorkingDate,
      noticeDaysRequired: exit.noticeDaysRequired,
      noticeShortfallWaived: exit.noticeShortfallWaived,
    },
  });

  return ok(exit);
}, { actorTypes: ['TENANT_USER'] });

/** Withdraws the exit. Impossible once the settlement has been paid. */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EXIT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const exit = await cancelExit(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'EXIT_CANCEL',
    entity: 'EMPLOYEE_EXIT',
    entityId: id,
    newValue: { employeeId: exit.employeeId, lastWorkingDate: exit.lastWorkingDate },
  });

  return ok(exit);
}, { actorTypes: ['TENANT_USER'] });
