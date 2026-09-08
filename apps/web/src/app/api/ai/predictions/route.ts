import type { NextRequest } from 'next/server';
import { aiPredictionQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { predictMany } from '@/server/services/ai/prediction.service';
import { ok } from '@/lib/http';

/**
 * Bulk lookup for list screens — one call per page of rows rather than one per
 * row. Ids come in comma-separated and are scored in a single feature query.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.AI_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = aiPredictionQuerySchema.parse(Object.fromEntries(searchParams));

  const ids = query.entityIds
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    // A page is at most 100 rows; the cap stops a crafted request scoring the whole tenant.
    .slice(0, 200);

  const predictions = await predictMany(tenantId, query.entityType, ids);
  return ok(Object.fromEntries(predictions));
}, { actorTypes: ['TENANT_USER'] });
