import type { NextRequest } from 'next/server';
import { PERMISSIONS, raiseSelfClaimSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { raiseSelfClaim } from '@/server/services/self-service.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Raising an expense claim against oneself.
 *
 * Whether the claim is taxable is settled at approval, not asserted here —
 * that is a decision about the expense, and it is not the claimant's to make.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const body = raiseSelfClaimSchema.parse(await req.json());

  const claim = await raiseSelfClaim(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'SELF_CLAIM_RAISE',
    entity: 'REIMBURSEMENT',
    entityId: claim.id,
    newValue: {
      documentNumber: claim.documentNumber,
      category: body.category,
      expenseDate: body.expenseDate,
      claimedAmount: body.claimedAmount,
    },
  });

  return ok(claim, 201);
}, { actorTypes: ['TENANT_USER'] });
