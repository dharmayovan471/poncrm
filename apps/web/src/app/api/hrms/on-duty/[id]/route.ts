import { decideRequestSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelRequest, decideOnDuty } from '@/server/services/attendance-request.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Approves or rejects. Approving marks the covered working days on duty. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OD_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideRequestSchema.parse(await req.json());

  const row = await decideOnDuty(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: `OD_${body.decision}`,
    entity: 'ON_DUTY_REQUEST',
    entityId: id,
    newValue: { documentNumber: row.documentNumber, decision: body.decision, daysApplied: row.daysApplied, remarks: body.decisionRemarks },
  });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });

/** Withdraws a request that has not been decided yet. */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OD_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const row = await cancelRequest(tenantId, 'ON_DUTY', id, RequestContext.current().userId);
  await audit({ action: 'OD_CANCEL', entity: 'ON_DUTY_REQUEST', entityId: id, newValue: { documentNumber: row.documentNumber } });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
