import type { NextRequest } from 'next/server';
import { reportQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getReportSpec } from '@/server/services/reports/report-registry';
import { NotFoundError, ok } from '@/lib/http';

/**
 * Runs one report. Every report is tenant-scoped inside its own query builder
 * and additionally gated on its own permission, so REPORT_VIEW alone does not
 * grant sight of, say, invoices.
 */
export const GET = withAuth<{ id: string }>(async (req: NextRequest, ctx) => {
  const { id } = await ctx.params;
  const spec = getReportSpec(id);
  if (!spec) throw new NotFoundError('Report');

  requirePermission(PERMISSIONS.REPORT_VIEW);
  requirePermission(spec.permission);

  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = reportQuerySchema.parse(Object.fromEntries(searchParams));

  const result = await spec.run(tenantId, query);

  return ok({
    definition: {
      id: spec.id,
      name: spec.name,
      group: spec.group,
      description: spec.description,
      note: spec.note,
      filters: spec.filters,
      columns: spec.columns,
    },
    ...result,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / query.pageSize)),
  });
}, { actorTypes: ['TENANT_USER'] });
