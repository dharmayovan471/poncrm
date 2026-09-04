import type { NextRequest } from 'next/server';
import { stockQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listStock } from '@/server/services/inventory.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = stockQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listStock(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
