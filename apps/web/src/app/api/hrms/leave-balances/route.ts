import type { NextRequest } from 'next/server';
import { leaveBalanceQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listBalances } from '@/server/services/leave.service';
import { ok } from '@/lib/http';

/** Entitlement, taken, and what is actually free to spend today (§34). */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await listBalances(tenantId, leaveBalanceQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });
