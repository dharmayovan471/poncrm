import type { NextRequest } from 'next/server';
import { leaveTypeSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listLeaveTypes, upsertLeaveType } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Leave types and the policy attached to each (§32).
 *
 * Not part of the generic master wizard: a leave type carries quota, accrual,
 * carry-forward and eligibility rules, and a name-only drawer would leave every
 * one of them behind.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const includeInactive = new URL(req.url).searchParams.get('includeInactive') === 'true';
  return ok({ items: await listLeaveTypes(tenantId, includeInactive) });
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_POLICY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = leaveTypeSchema.parse(await req.json());

  const row = await upsertLeaveType(tenantId, null, body, RequestContext.current().userId);
  await audit({ action: 'LEAVE_TYPE_CREATE', entity: 'LEAVE_TYPE', entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
