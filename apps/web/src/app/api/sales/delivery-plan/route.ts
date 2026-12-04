import type { NextRequest } from 'next/server';
import { PERMISSIONS, deliveryPlanBoardQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deliveryPlanBoard } from '@/server/services/delivery-plan.service';
import { ok } from '@/lib/http';

/** Everything due for dispatch on open sale orders, by date. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SO_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok(await deliveryPlanBoard(tenantId, deliveryPlanBoardQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });
