import { overtimeTypeSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { upsertOvertimeType } from '@/server/services/attendance-request.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Edits an overtime type.
 *
 * Claims already approved keep the rate they were approved at — it is copied
 * onto the claim at the moment of approval — so this only changes what future
 * claims are worth.
 */
export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.HRMS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = overtimeTypeSchema.parse(await req.json());

  const row = await upsertOvertimeType(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'OVERTIME_TYPE_UPDATE', entity: 'OVERTIME_TYPE', entityId: id, newValue: row });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
