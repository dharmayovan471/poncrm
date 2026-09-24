import type { NextRequest } from 'next/server';
import { PERMISSIONS, updateStatutorySettingsSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getStatutorySettings, updateStatutorySettings } from '@/server/services/statutory.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Which statutory deductions apply to this tenant (§31).
 *
 * Kept separate from whether a rate has been entered, because "we are not
 * covered by ESI" and "nobody has entered the ESI rate yet" are different
 * situations and only one of them is a problem the payroll run should report.
 */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.STATUTORY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getStatutorySettings(tenantId));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STATUTORY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = updateStatutorySettingsSchema.parse(await req.json());

  const before = await getStatutorySettings(tenantId);
  const row = await updateStatutorySettings(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'STATUTORY_SETTINGS_UPDATE', entity: 'STATUTORY_SETTINGS', entityId: row.id, oldValue: before, newValue: row });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
