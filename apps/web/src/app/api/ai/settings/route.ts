import { PERMISSIONS, updateAiSettingsSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getAiSettings, updateAiSettings } from '@/server/services/ai/ai-settings.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.AI_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getAiSettings(tenantId));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth(async (req) => {
  requirePermission(PERMISSIONS.AI_SETTINGS_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = updateAiSettingsSchema.parse(await req.json());

  const { before, after } = await updateAiSettings(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'AI_SETTINGS_UPDATE', entity: 'AI_SETTINGS', entityId: tenantId, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
