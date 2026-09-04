import type { NextRequest } from 'next/server';
import { batchListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listBatches } from '@/server/services/batch-serial.service';
import { ok } from '@/lib/http';

/** Batch tracking. Read-only — batches are created by posting a goods receipt. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.BATCH_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = batchListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listBatches(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
