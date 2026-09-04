import type { NextRequest } from 'next/server';
import { createCurrencySchema, currencyListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createCurrency, listCurrencies } from '@/server/services/currency.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CURRENCY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = currencyListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listCurrencies(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CURRENCY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createCurrencySchema.parse(await req.json());

  const currency = await createCurrency(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'CURRENCY_CREATE', entity: 'CURRENCY', entityId: currency.id, newValue: currency });

  return ok(currency, 201);
}, { actorTypes: ['TENANT_USER'] });
