import { assignPlanSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { assignPlan } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_ASSIGN_PLAN);
  const { id } = await ctx.params;
  const body = assignPlanSchema.parse(await req.json());

  const { before, after } = await assignPlan(id, body.subscriptionPlanId, body.subscriptionStartDate, body.subscriptionExpiryDate, RequestContext.current().userId);
  await audit({
    action: 'TENANT_ASSIGN_PLAN',
    entity: 'TENANT',
    entityId: id,
    oldValue: { subscriptionPlanId: before.subscriptionPlanId },
    newValue: { subscriptionPlanId: after.subscriptionPlanId },
  });

  return ok(after);
}, { actorTypes: ['SUPER_ADMIN'] });
