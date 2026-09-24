import { decideReimbursementSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelReimbursement, decideReimbursement } from '@/server/services/loan.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Approves or rejects a claim (§41).
 *
 * An approval may cut the amount back — "approve the taxi, not the dinner" is a
 * real outcome — but never raise it above what was claimed. Whether the payment
 * is taxable in the employee's hands is settled here too, because it is a
 * decision about this claim rather than a property of the category.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.REIMBURSEMENT_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideReimbursementSchema.parse(await req.json());

  const claim = await decideReimbursement(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: `REIMBURSEMENT_${body.decision}`,
    entity: 'REIMBURSEMENT',
    entityId: id,
    newValue: {
      documentNumber: claim.documentNumber,
      decision: body.decision,
      claimedAmount: claim.claimedAmount,
      approvedAmount: claim.approvedAmount,
      isTaxable: claim.isTaxable,
      remarks: body.decisionRemarks,
    },
  });

  return ok(claim);
}, { actorTypes: ['TENANT_USER'] });

/** Withdraws a claim that has not been decided. */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.REIMBURSEMENT_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const claim = await cancelReimbursement(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'REIMBURSEMENT_CANCEL', entity: 'REIMBURSEMENT', entityId: id, newValue: { documentNumber: claim.documentNumber } });

  return ok(claim);
}, { actorTypes: ['TENANT_USER'] });
