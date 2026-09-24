import { decideOvertimeSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelRequest, decideOvertimeClaim } from '@/server/services/attendance-request.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Approves or rejects a claim. An approval may cut the hours back, and freezes
 * the rate onto the claim so a later edit to the overtime type cannot restate
 * what was agreed.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OVERTIME_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideOvertimeSchema.parse(await req.json());

  const row = await decideOvertimeClaim(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: `OVERTIME_${body.decision}`,
    entity: 'OVERTIME_CLAIM',
    entityId: id,
    newValue: {
      documentNumber: row.documentNumber,
      decision: body.decision,
      claimedMinutes: row.claimedMinutes,
      approvedMinutes: row.approvedMinutes,
      rateBasis: row.rateBasis,
      rateMultiplier: row.rateMultiplier,
      remarks: body.decisionRemarks,
    },
  });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OVERTIME_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const row = await cancelRequest(tenantId, 'OVERTIME', id, RequestContext.current().userId);
  await audit({ action: 'OVERTIME_CANCEL', entity: 'OVERTIME_CLAIM', entityId: id, newValue: { documentNumber: row.documentNumber } });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
