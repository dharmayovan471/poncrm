import type { NextRequest } from 'next/server';
import { leavePolicySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createLeavePolicy, listLeavePolicies } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Leave Policy — which leave types apply to which employee category/grade
 * (spec §16). Eligibility only; a leave type's own quota/accrual/carry-forward
 * rules stay owned by `leaveTypes` alone.
 */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok({ items: await listLeavePolicies(tenantId) });
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_POLICY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = leavePolicySchema.parse(await req.json());

  const row = await createLeavePolicy(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'LEAVE_POLICY_CREATE', entity: 'LEAVE_POLICY', entityId: row.id, newValue: { name: row.name, leaveTypeIds: body.leaveTypeIds } });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
