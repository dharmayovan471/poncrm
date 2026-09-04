import type { NextRequest } from 'next/server';
import { mdDashboardQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getMdDashboard, type MdVisibility } from '@/server/services/md-dashboard.service';
import { ok } from '@/lib/http';

/**
 * GET /api/tenant/dashboard/md — the MD 360° executive rollup.
 *
 * `MD_DASHBOARD_VIEW` gates the endpoint itself. Which panels actually carry
 * data is decided separately, per panel, from the caller's own permission
 * set — an MD dashboard viewer who does not also hold `STOCK_VIEW` gets an
 * Inventory panel marked `restricted`, not inventory figures let in through
 * a side door because they happened to reach a dashboard endpoint. This is
 * the same reasoning as the frontend RBAC layer built earlier: the API is
 * the actual boundary, and a rollup screen does not get to be an exception
 * to it.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.MD_DASHBOARD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const store = RequestContext.current();

  const visibility: MdVisibility = {
    crm: store.permissions.includes(PERMISSIONS.OPPORTUNITY_VIEW),
    marketing: store.permissions.includes(PERMISSIONS.CAMPAIGN_VIEW),
    purchase: store.permissions.includes(PERMISSIONS.PO_VIEW),
    inventory: store.permissions.includes(PERMISSIONS.STOCK_VIEW),
  };

  const { searchParams } = new URL(req.url);
  const filters = mdDashboardQuerySchema.parse(Object.fromEntries(searchParams));

  return ok(await getMdDashboard(tenantId, filters, visibility));
}, { actorTypes: ['TENANT_USER'] });
