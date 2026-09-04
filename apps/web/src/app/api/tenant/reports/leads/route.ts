import type { NextRequest } from 'next/server';
import { leadListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLeadReport } from '@/server/services/lead-report.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAD_REPORT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = leadListQuerySchema.parse(Object.fromEntries(searchParams));
  const result = await getLeadReport(tenantId, query);
  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
