import type { NextRequest } from 'next/server';
import { PERMISSIONS, rateLookupQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { resolveRate } from '@/server/services/currency.service';
import { ok } from '@/lib/http';

/** The rate in force for a pair on a given date — the one a document should use. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.EXCHANGE_RATE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = rateLookupQuerySchema.parse(Object.fromEntries(searchParams));

  return ok(await resolveRate(tenantId, query.fromCurrencyId, query.toCurrencyId, query.onDate));
}, { actorTypes: ['TENANT_USER'] });
