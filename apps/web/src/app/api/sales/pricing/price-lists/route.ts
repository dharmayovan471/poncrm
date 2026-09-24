import type { NextRequest } from 'next/server';
import { createPriceListSchema, PERMISSIONS, priceListListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createPriceList, listPriceLists } from '@/server/services/price-list.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PRICE_LIST_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = priceListListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listPriceLists(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PRICE_LIST_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createPriceListSchema.parse(await req.json());

  const list = await createPriceList(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PRICE_LIST_CREATE', entity: 'PRICE_LIST', entityId: list.id, newValue: list });

  return ok(list, 201);
}, { actorTypes: ['TENANT_USER'] });
