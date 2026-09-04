import { manageModulesSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getTenantById, setTenantModules } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_VIEW);
  const { id } = await ctx.params;
  const tenant = await getTenantById(id);
  return ok({ enabledModules: tenant.enabledModules });
}, { actorTypes: ['SUPER_ADMIN'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_MANAGE_MODULES);
  const { id } = await ctx.params;
  const body = manageModulesSchema.parse(await req.json());

  const { before, after } = await setTenantModules(id, body.enabledModules, RequestContext.current().userId);
  await audit({
    action: 'TENANT_MANAGE_MODULES',
    entity: 'TENANT',
    entityId: id,
    oldValue: { enabledModules: before.enabledModules },
    newValue: { enabledModules: after.enabledModules },
  });

  return ok(after);
}, { actorTypes: ['SUPER_ADMIN'] });
