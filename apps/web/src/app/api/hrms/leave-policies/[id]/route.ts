import { leavePolicySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteLeavePolicy, updateLeavePolicy } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAVE_POLICY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = leavePolicySchema.parse(await req.json());

  const row = await updateLeavePolicy(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'LEAVE_POLICY_UPDATE', entity: 'LEAVE_POLICY', entityId: id, newValue: { name: row.name, leaveTypeIds: body.leaveTypeIds } });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAVE_POLICY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteLeavePolicy(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'LEAVE_POLICY_DELETE', entity: 'LEAVE_POLICY', entityId: id, oldValue: { name: removed.name } });

  return ok({ message: `${removed.name} removed.` });
}, { actorTypes: ['TENANT_USER'] });
