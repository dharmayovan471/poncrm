import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listApplicableStatutoryForms } from '@/server/services/statutory.service';
import { ok } from '@/lib/http';

/** GET /api/hrms/statutory/forms-applicable — every form currently in force. Powers `/hrms/reports/statutory`. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HR_REPORT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const asOf = new URL(req.url).searchParams.get('asOf') ?? undefined;
  return ok({ items: await listApplicableStatutoryForms(tenantId, asOf ?? undefined) });
}, { actorTypes: ['TENANT_USER'] });
