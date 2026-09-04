import type { NextRequest } from 'next/server';
import { stockLedgerQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listStockLedger } from '@/server/services/inventory.service';
import { ok } from '@/lib/http';

/**
 * GET only, by design. The stock ledger is immutable — there is no endpoint
 * anywhere in the API that updates or deletes a ledger row. Corrections are
 * new reversing transactions.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = stockLedgerQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listStockLedger(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
