import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getNegotiationDashboard, type CommercialRange } from '@/server/services/commercial-dashboard.service';
import { ok } from '@/lib/http';

/** Everything the Negotiation Dashboard needs, in one round trip (spec §28). */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  requirePermission(PERMISSIONS.NEGOTIATION_VIEW);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const range: CommercialRange = {
    dateFrom: searchParams.get('dateFrom') ?? undefined,
    dateTo: searchParams.get('dateTo') ?? undefined,
    customerId: searchParams.get('customerId') ?? undefined,
  };

  return ok(await getNegotiationDashboard(tenantId, range));
}, { actorTypes: ['TENANT_USER'] });
