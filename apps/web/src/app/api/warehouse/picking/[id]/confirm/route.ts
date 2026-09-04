import { confirmPickSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { confirmPickTask } from '@/server/services/warehouse-ops.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PICK_EXECUTE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = confirmPickSchema.parse(await req.json());

  const { before, after } = await confirmPickTask(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PICK_CONFIRM', entity: 'PICK_TASK', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
