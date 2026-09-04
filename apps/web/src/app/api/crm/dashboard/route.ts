import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getCrmDashboard } from '@/server/services/crm-dashboard.service';
import { ok } from '@/lib/http';

const querySchema = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  assignedTo: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
});

/** KPIs and every chart series in one round trip, all scoped by the same filters. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = querySchema.parse(Object.fromEntries(searchParams));
  return ok(await getCrmDashboard(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
