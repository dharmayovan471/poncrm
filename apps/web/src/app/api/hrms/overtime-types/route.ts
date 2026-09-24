import type { NextRequest } from 'next/server';
import { overtimeTypeSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listOvertimeTypes, upsertOvertimeType } from '@/server/services/attendance-request.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Overtime types and their rates (§31).
 *
 * Not part of the generic master wizard: a type carries a multiplier or a flat
 * rate, and a name-only drawer would leave the rate behind.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OVERTIME_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const includeInactive = new URL(req.url).searchParams.get('includeInactive') === 'true';
  return ok({ items: await listOvertimeTypes(tenantId, includeInactive) });
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HRMS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = overtimeTypeSchema.parse(await req.json());

  const row = await upsertOvertimeType(tenantId, null, body, RequestContext.current().userId);
  await audit({ action: 'OVERTIME_TYPE_CREATE', entity: 'OVERTIME_TYPE', entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
