import { NextResponse, type NextRequest } from 'next/server';
import { employeeListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { exportEmployeesCsv } from '@/server/services/employee-report.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET /api/hrms/employees/export — the Employee Register's "Export" (all rows matching the current filters, or a bulk-bar selection via `?ids=`). */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.EMPLOYEE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = employeeListQuerySchema.parse(Object.fromEntries(searchParams));
  const ids = (searchParams.get('ids') ?? '').split(',').map((s) => s.trim()).filter((s) => UUID_RE.test(s));
  const csv = await exportEmployeesCsv(tenantId, query, ids.length > 0 ? ids : undefined);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="employees-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}, { actorTypes: ['TENANT_USER'] });
