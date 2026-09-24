import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { z } from 'zod';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listLedger } from '@/server/services/leave.service';
import { ok } from '@/lib/http';

const querySchema = z.object({
  employeeId: z.string().uuid(),
  year: z.coerce.number().int().min(2000).max(2100).default(new Date().getFullYear()),
});

/**
 * Every movement of an employee's balances for a year.
 *
 * This is what answers a question about a balance being lower than expected: a
 * list of rows, each saying what happened and what the balance became after it.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = querySchema.parse(Object.fromEntries(searchParams));
  return ok({ items: await listLedger(tenantId, query.employeeId, query.year) });
}, { actorTypes: ['TENANT_USER'] });
