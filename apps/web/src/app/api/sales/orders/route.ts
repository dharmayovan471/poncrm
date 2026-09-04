import type { NextRequest } from 'next/server';
import { createSaleOrderSchema, PERMISSIONS, saleOrderListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createSaleOrder, listSaleOrders } from '@/server/services/sale-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SO_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = saleOrderListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listSaleOrders(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SO_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createSaleOrderSchema.parse(await req.json());

  const order = await createSaleOrder(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'SALE_ORDER_CREATE', entity: 'SALE_ORDER', entityId: order.id, newValue: order });

  return ok(order, 201);
}, { actorTypes: ['TENANT_USER'] });
