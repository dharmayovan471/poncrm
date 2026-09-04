import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  getPurchaseByCategory,
  getPurchaseByProduct,
  getPurchaseBySupplier,
  getPurchaseByWarehouse,
  getPurchaseOrderStatusBreakdown,
  getPurchaseReturnTrend,
  getPurchaseSummary,
  getPurchaseTrend,
  getRecentGrns,
  type DashboardRange,
} from '@/server/services/purchase-dashboard.service';
import { ok } from '@/lib/http';

/** Everything the Purchase Dashboard needs, in one round trip. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  requirePermission(PERMISSIONS.PO_VIEW);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const range: DashboardRange = {
    dateFrom: searchParams.get('dateFrom') ?? undefined,
    dateTo: searchParams.get('dateTo') ?? undefined,
    warehouseId: searchParams.get('warehouseId') ?? undefined,
    supplierId: searchParams.get('supplierId') ?? undefined,
  };

  const [summary, trend, bySupplier, byCategory, byProduct, byWarehouse, returnTrend, statusBreakdown, recentGrns] =
    await Promise.all([
      getPurchaseSummary(tenantId, range),
      getPurchaseTrend(tenantId, range),
      getPurchaseBySupplier(tenantId, range),
      getPurchaseByCategory(tenantId, range),
      getPurchaseByProduct(tenantId, range),
      getPurchaseByWarehouse(tenantId, range),
      getPurchaseReturnTrend(tenantId, range),
      getPurchaseOrderStatusBreakdown(tenantId),
      getRecentGrns(tenantId),
    ]);

  return ok({ summary, trend, bySupplier, byCategory, byProduct, byWarehouse, returnTrend, statusBreakdown, recentGrns });
}, { actorTypes: ['TENANT_USER'] });