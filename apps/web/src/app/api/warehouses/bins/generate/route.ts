import type { NextRequest } from 'next/server';
import { generateBinsSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { generateBins } from '@/server/services/warehouse-location.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Fills a rack with a grid of bins in one call. */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = generateBinsSchema.parse(await req.json());

  const result = await generateBins(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'BIN_GENERATE',
    entity: 'RACK',
    entityId: body.rackId,
    newValue: { created: result.created, skipped: result.skipped, rows: body.rows, columns: body.columns },
  });

  return ok({ created: result.created, skipped: result.skipped }, 201);
}, { actorTypes: ['TENANT_USER'] });
