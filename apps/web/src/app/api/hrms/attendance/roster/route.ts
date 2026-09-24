import type { NextRequest } from 'next/server';
import { generateRosterSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { generateRoster } from '@/server/services/attendance.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Lays out a period: one day per employee, weekly offs and holidays already
 * filled in and everything else NOT_MARKED.
 *
 * Safe to re-run — days that already exist are left exactly as they are, so a
 * second generation can never overwrite attendance already marked.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ROSTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = generateRosterSchema.parse(await req.json());

  const result = await generateRoster(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'ATTENDANCE_ROSTER_GENERATE',
    entity: 'ATTENDANCE',
    entityId: null,
    newValue: { fromDate: body.fromDate, toDate: body.toDate, ...result },
  });

  return ok(result, 201);
}, { actorTypes: ['TENANT_USER'] });
