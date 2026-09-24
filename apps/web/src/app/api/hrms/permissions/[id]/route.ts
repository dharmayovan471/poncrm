import { decideRequestSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelRequest, decidePermission } from '@/server/services/attendance-request.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Approving records the minutes on the day; the employee stays present. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PERMISSION_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideRequestSchema.parse(await req.json());

  const row = await decidePermission(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: `PERMISSION_${body.decision}`,
    entity: 'PERMISSION_REQUEST',
    entityId: id,
    newValue: { documentNumber: row.documentNumber, decision: body.decision, minutes: row.minutes, remarks: body.decisionRemarks },
  });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PERMISSION_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const row = await cancelRequest(tenantId, 'PERMISSION', id, RequestContext.current().userId);
  await audit({ action: 'PERMISSION_CANCEL', entity: 'PERMISSION_REQUEST', entityId: id, newValue: { documentNumber: row.documentNumber } });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
