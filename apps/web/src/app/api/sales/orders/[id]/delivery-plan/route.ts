import { PERMISSIONS, saveDeliveryPlanSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getDeliveryPlan, saveDeliveryPlan } from '@/server/services/delivery-plan.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** The order's delivery plan: lots of date, quantity and address per line, with what is already delivered. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SO_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getDeliveryPlan(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

/** Saves the whole plan (replaces the previous one). Deliveries are not touched. */
export const PUT = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SO_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = saveDeliveryPlanSchema.parse(await req.json());
  const plan = await saveDeliveryPlan(tenantId, id, body, RequestContext.current().userId!);
  await audit({ action: 'SALE_ORDER_DELIVERY_PLAN_SAVE', entity: 'SALE_ORDER', entityId: id, newValue: { lots: body.rows.length } });
  return ok(plan);
}, { actorTypes: ['TENANT_USER'] });
