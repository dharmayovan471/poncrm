import type { NextRequest } from 'next/server';
import { createStockCountSchema, PERMISSIONS, stockCountListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createStockCount, listStockCounts } from '@/server/services/stock-count.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_COUNT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = stockCountListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listStockCounts(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_COUNT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createStockCountSchema.parse(await req.json());

  const countDoc = await createStockCount(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'STOCK_COUNT_CREATE', entity: 'STOCK_COUNT', entityId: countDoc.id, newValue: countDoc });

  return ok(countDoc, 201);
}, { actorTypes: ['TENANT_USER'] });
