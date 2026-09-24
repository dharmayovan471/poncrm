import { leaveTypeSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLeaveType, upsertLeaveType } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getLeaveType(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Changes a policy.
 *
 * Applies from now on. Balances already credited stay as they are — the ledger
 * is append-only — and requests already raised keep the cost they froze.
 */
export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAVE_POLICY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = leaveTypeSchema.parse(await req.json());

  const before = await getLeaveType(tenantId, id);
  const row = await upsertLeaveType(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'LEAVE_TYPE_UPDATE', entity: 'LEAVE_TYPE', entityId: id, oldValue: before, newValue: row });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
