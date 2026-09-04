import type { NextRequest } from 'next/server';
import { createPurchaseOrderSchema, purchaseOrderListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createPurchaseOrder, listPurchaseOrders } from '@/server/services/purchase-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PO_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = purchaseOrderListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listPurchaseOrders(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PO_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createPurchaseOrderSchema.parse(await req.json());

  const order = await createPurchaseOrder(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PO_CREATE', entity: 'PURCHASE_ORDER', entityId: order.id, newValue: order });

  return ok(order, 201);
}, { actorTypes: ['TENANT_USER'] });
