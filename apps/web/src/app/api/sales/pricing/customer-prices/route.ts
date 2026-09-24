import type { NextRequest } from 'next/server';
import { createCustomerSpecialPriceSchema, customerSpecialPriceListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createCustomerSpecialPrice, listCustomerSpecialPrices } from '@/server/services/price-list.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CUSTOMER_PRICE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = customerSpecialPriceListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listCustomerSpecialPrices(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CUSTOMER_PRICE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createCustomerSpecialPriceSchema.parse(await req.json());

  const price = await createCustomerSpecialPrice(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_PRICE_CREATE', entity: 'CUSTOMER_SPECIAL_PRICE', entityId: price.id, newValue: price });

  return ok(price, 201);
}, { actorTypes: ['TENANT_USER'] });
