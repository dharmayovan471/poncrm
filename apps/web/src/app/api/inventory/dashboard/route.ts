import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  getLowStockItems,
  getMovementByType,
  getMovementRanking,
  getStockMovementTrend,
  getStockSummary,
  getStockValueByCategory,
  getStockValueByWarehouse,
} from '@/server/services/inventory-dashboard.service';
import type { DashboardRange } from '@/server/services/purchase-dashboard.service';
import { ok } from '@/lib/http';

/** Everything the Stock Dashboard needs, in one round trip. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  requirePermission(PERMISSIONS.STOCK_VIEW);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const warehouseId = searchParams.get('warehouseId') ?? undefined;
  const range: DashboardRange = {
    dateFrom: searchParams.get('dateFrom') ?? undefined,
    dateTo: searchParams.get('dateTo') ?? undefined,
    warehouseId,
  };

  const [summary, byWarehouse, byCategory, movementTrend, movementByType, ranking, lowStock] = await Promise.all([
    getStockSummary(tenantId, warehouseId),
    getStockValueByWarehouse(tenantId),
    getStockValueByCategory(tenantId),
    getStockMovementTrend(tenantId, range),
    getMovementByType(tenantId, range),
    getMovementRanking(tenantId, range),
    getLowStockItems(tenantId),
  ]);

  return ok({ summary, byWarehouse, byCategory, movementTrend, movementByType, ranking, lowStock });
}, { actorTypes: ['TENANT_USER'] });