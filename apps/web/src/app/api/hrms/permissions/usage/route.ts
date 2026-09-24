import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { z } from 'zod';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { permissionUsage } from '@/server/services/attendance-request.service';
import { ok } from '@/lib/http';

const querySchema = z.object({
  employeeId: z.string().uuid(),
  /** Any date in the month being asked about. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
});

/**
 * What an employee has used of the month's permission allowance, and what the
 * limits are — so the form can say "1 of 2 used" before anything is typed.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PERMISSION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = querySchema.parse(Object.fromEntries(searchParams));

  return ok(await permissionUsage(tenantId, query.employeeId, query.date));
}, { actorTypes: ['TENANT_USER'] });
