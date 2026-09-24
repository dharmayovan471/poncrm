import type { NextRequest } from 'next/server';
import { adjustLeaveBalanceSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { adjustBalance } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Corrects a balance by hand.
 *
 * Never an overwrite: the adjustment is a ledger row like any other, carrying
 * the reason the caller gave. That is why the note is required rather than
 * optional — a balance that moved with no explanation is exactly what an audit
 * stops on.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_BALANCE_ADJUST);
  const tenantId = RequestContext.requireTenantId();
  const body = adjustLeaveBalanceSchema.parse(await req.json());

  const result = await adjustBalance(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'LEAVE_BALANCE_ADJUST',
    entity: 'LEAVE_BALANCE',
    entityId: null,
    newValue: { ...body, availableAfter: result.available },
  });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
