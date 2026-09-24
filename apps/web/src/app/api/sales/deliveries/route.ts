import type { NextRequest } from 'next/server';
import { createDeliverySchema, deliveryListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createAndPostDelivery, getDeliveryById, listDeliveries } from '@/server/services/delivery.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DELIVERY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = deliveryListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listDeliveries(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Creating a delivery posts it to stock in the same transaction, so this
 * endpoint requires DELIVERY_POST as well as DELIVERY_CREATE — shipping
 * goods and moving inventory are inseparable here, mirroring GRN_CREATE +
 * GRN_POST.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DELIVERY_CREATE);
  requirePermission(PERMISSIONS.DELIVERY_POST);
  const tenantId = RequestContext.requireTenantId();
  const body = createDeliverySchema.parse(await req.json());

  const { delivery, saleOrder } = await createAndPostDelivery(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'DELIVERY_POST',
    entity: 'DELIVERY',
    entityId: delivery.id,
    newValue: { delivery, saleOrderStatus: saleOrder.status },
  });

  return ok(await getDeliveryById(tenantId, delivery.id), 201);
}, { actorTypes: ['TENANT_USER'] });
