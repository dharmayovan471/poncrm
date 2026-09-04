import type { NextRequest } from 'next/server';
import { createExchangeRateSchema, exchangeRateListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createExchangeRate, listExchangeRates } from '@/server/services/currency.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.EXCHANGE_RATE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = exchangeRateListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listExchangeRates(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.EXCHANGE_RATE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createExchangeRateSchema.parse(await req.json());

  const rate = await createExchangeRate(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'EXCHANGE_RATE_CREATE', entity: 'EXCHANGE_RATE', entityId: rate.id, newValue: rate });

  return ok(rate, 201);
}, { actorTypes: ['TENANT_USER'] });
