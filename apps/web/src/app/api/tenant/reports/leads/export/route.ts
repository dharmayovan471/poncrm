import { NextResponse, type NextRequest } from 'next/server';
import { leadListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { exportLeadsCsv } from '@/server/services/lead-report.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAD_REPORT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = leadListQuerySchema.parse(Object.fromEntries(searchParams));
  // The bulk-action bar's "Export selected" — a comma-separated id list, ignored (malformed entries silently dropped) rather than 422ing a whole export over one bad id.
  const ids = (searchParams.get('ids') ?? '').split(',').map((s) => s.trim()).filter((s) => UUID_RE.test(s));
  const csv = await exportLeadsCsv(tenantId, query, ids.length > 0 ? ids : undefined);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="leads-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}, { actorTypes: ['TENANT_USER'] });
