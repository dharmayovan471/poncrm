import type { NextRequest } from 'next/server';
import { createOvertimeClaimSchema, hrRequestListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createOvertimeClaim, listOvertimeClaims } from '@/server/services/attendance-request.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OVERTIME_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await listOvertimeClaims(tenantId, hrRequestListQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Claims overtime for a day.
 *
 * The minutes the register actually measured are copied onto the claim so the
 * approver can see a claim that exceeds them, rather than having to go looking.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OVERTIME_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createOvertimeClaimSchema.parse(await req.json());

  const row = await createOvertimeClaim(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'OVERTIME_CLAIM_CREATE',
    entity: 'OVERTIME_CLAIM',
    entityId: row.id,
    newValue: {
      documentNumber: row.documentNumber,
      overtimeDate: row.overtimeDate,
      claimedMinutes: row.claimedMinutes,
      recordedMinutes: row.recordedMinutes,
    },
  });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
