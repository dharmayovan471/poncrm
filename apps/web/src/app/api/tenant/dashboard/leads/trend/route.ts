import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLeadTrend, type TrendGranularity } from '@/server/services/lead-dashboard.service';
import { ok } from '@/lib/http';

const GRANULARITIES: TrendGranularity[] = ['daily', 'weekly', 'monthly'];

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const raw = new URL(req.url).searchParams.get('granularity');
  const granularity = GRANULARITIES.includes(raw as TrendGranularity) ? (raw as TrendGranularity) : 'monthly';
  const trend = await getLeadTrend(tenantId, granularity);
  return ok(trend);
}, { actorTypes: ['TENANT_USER'] });
