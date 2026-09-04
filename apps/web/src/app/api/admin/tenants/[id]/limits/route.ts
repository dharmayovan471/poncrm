import { manageLimitsSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { setTenantLimits } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_MANAGE_LIMITS);
  const { id } = await ctx.params;
  const body = manageLimitsSchema.parse(await req.json());

  const { before, after } = await setTenantLimits(id, body.maxUsers, RequestContext.current().userId);
  await audit({
    action: 'TENANT_MANAGE_LIMITS',
    entity: 'TENANT',
    entityId: id,
    oldValue: { maxUsers: before.maxUsers },
    newValue: { maxUsers: after.maxUsers },
  });

  return ok(after);
}, { actorTypes: ['SUPER_ADMIN'] });
