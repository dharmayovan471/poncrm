import type { NextRequest } from 'next/server';
import { leadDashboardQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLeadDashboardOverview, type TrendGranularity } from '@/server/services/lead-dashboard.service';
import { ok } from '@/lib/http';

const GRANULARITIES: TrendGranularity[] = ['daily', 'weekly', 'monthly'];

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const filters = leadDashboardQuerySchema.parse(Object.fromEntries(searchParams));
  const rawGranularity = searchParams.get('granularity');
  const granularity = GRANULARITIES.includes(rawGranularity as TrendGranularity) ? (rawGranularity as TrendGranularity) : 'monthly';

  const overview = await getLeadDashboardOverview(tenantId, filters, granularity);
  return ok(overview);
}, { actorTypes: ['TENANT_USER'] });
