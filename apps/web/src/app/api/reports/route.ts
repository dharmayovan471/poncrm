import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { listReportDefinitions } from '@/server/services/reports/report-registry';
import { ok } from '@/lib/http';

/** The reports catalogue that drives the Reports menu. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.REPORT_VIEW);
  return ok(listReportDefinitions());
}, { actorTypes: ['TENANT_USER'] });
