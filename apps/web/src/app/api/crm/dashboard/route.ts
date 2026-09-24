import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getCrmDashboard } from '@/server/services/crm-dashboard.service';
import { ok } from '@/lib/http';

/** Mirrors `csvUuidArray()` in `lead.schema.ts` — its own copy so this route has no dependency on the Lead List schema. */
const csvUuidArray = () =>
  z.preprocess((v) => {
    if (v === undefined || v === null || v === '') return undefined;
    const parts = Array.isArray(v) ? v : String(v).split(',');
    const ids = parts.map((p) => String(p).trim()).filter(Boolean);
    return ids.length ? ids : undefined;
  }, z.array(z.string().uuid()).max(100).optional());

const querySchema = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  dateBasis: z.enum(['CREATED', 'FOLLOW_UP']).optional(),
  assignedTo: z.string().uuid().optional(),
  assignedToIds: csvUuidArray(),
  territoryId: z.string().uuid().optional(),
  customerTypeIds: csvUuidArray(),
  search: z.string().max(255).optional(),
});

/** KPIs and every chart series in one round trip, all scoped by the same filters. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = querySchema.parse(Object.fromEntries(searchParams));
  return ok(await getCrmDashboard(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
