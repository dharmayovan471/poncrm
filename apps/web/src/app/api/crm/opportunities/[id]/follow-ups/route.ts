import { createLeadFollowUpSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createLeadFollowUp, listFollowUpsForParent } from '@/server/services/lead-follow-up.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FOLLOWUP_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const followUps = await listFollowUpsForParent(tenantId, { opportunityId: id });
  return ok(followUps);
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.FOLLOWUP_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createLeadFollowUpSchema.parse({ ...(await req.json()), opportunityId: id });

  const followUp = await createLeadFollowUp(tenantId, { opportunityId: id }, body, RequestContext.current().userId);
  await audit({ action: 'FOLLOWUP_CREATE', entity: 'OPPORTUNITY', entityId: id, newValue: followUp });

  return ok(followUp, 201);
}, { actorTypes: ['TENANT_USER'] });
