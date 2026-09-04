import type { NextRequest } from 'next/server';
import { createOpeningStockSchema, openingStockListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createOpeningStock, listOpeningStocks } from '@/server/services/opening-stock.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = openingStockListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listOpeningStocks(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OPENING_STOCK_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createOpeningStockSchema.parse(await req.json());

  const opening = await createOpeningStock(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'OPENING_STOCK_CREATE', entity: 'OPENING_STOCK', entityId: opening.id, newValue: opening });

  return ok(opening, 201);
}, { actorTypes: ['TENANT_USER'] });
