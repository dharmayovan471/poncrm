import type { NextRequest } from 'next/server';
import { createOnDutySchema, hrRequestListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createOnDuty, listOnDuty } from '@/server/services/attendance-request.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await listOnDuty(tenantId, hrRequestListQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Raises an on-duty request. Changes nothing about attendance — only the
 * approval writes through (§28).
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OD_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createOnDutySchema.parse(await req.json());

  const row = await createOnDuty(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'OD_CREATE',
    entity: 'ON_DUTY_REQUEST',
    entityId: row.id,
    newValue: { documentNumber: row.documentNumber, fromDate: row.fromDate, toDate: row.toDate, workingDays: row.workingDays },
  });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
