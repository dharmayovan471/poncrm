import type { NextRequest } from 'next/server';
import { serialListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listSerials } from '@/server/services/batch-serial.service';
import { ok } from '@/lib/http';

/** Serial units. Created by posting a goods receipt for a serial-tracked product. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SERIAL_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = serialListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listSerials(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
