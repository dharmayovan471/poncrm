import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { changeTenantStatus } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_SUSPEND);
  const { id } = await ctx.params;
  const { before, after } = await changeTenantStatus(id, 'SUSPENDED', RequestContext.current().userId);
  await audit({ action: 'TENANT_SUSPEND', entity: 'TENANT', entityId: id, oldValue: { status: before.status }, newValue: { status: after.status } });
  return ok(after);
}, { actorTypes: ['SUPER_ADMIN'] });
