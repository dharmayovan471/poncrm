import type { NextRequest } from 'next/server';
import { PERMISSIONS, previewLoanSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { buildSchedule } from '@/server/services/loan.service';
import { ok } from '@/lib/http';

/**
 * The instalment and the full repayment schedule, before committing (§40).
 *
 * Worked out server-side so the figure shown is the figure stored. The two
 * interest methods give materially different totals for the same headline rate,
 * which is precisely why somebody should see the schedule first.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOAN_VIEW);
  RequestContext.requireTenantId();
  const body = previewLoanSchema.parse(await req.json());
  return ok(buildSchedule(body));
}, { actorTypes: ['TENANT_USER'] });
