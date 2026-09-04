import { PERMISSIONS, updateOpportunitySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteOpportunity, getOpportunityById, updateOpportunity } from '@/server/services/opportunity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getOpportunityById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateOpportunitySchema.parse(await req.json());

  const { before, after } = await updateOpportunity(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'OPPORTUNITY_UPDATE', entity: 'OPPORTUNITY', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteOpportunity(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'OPPORTUNITY_DELETE', entity: 'OPPORTUNITY', entityId: id, oldValue: removed });

  return ok({ message: `${removed.opportunityName} deleted` });
}, { actorTypes: ['TENANT_USER'] });
