import { PERMISSIONS, setTeamMembersSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listTeamMembers, setTeamMembers } from '@/server/services/crm-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CRM_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listTeamMembers(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

/** Replaces the team's membership wholesale. */
export const PUT = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CRM_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = setTeamMembersSchema.parse(await req.json());

  const result = await setTeamMembers(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SALES_TEAM_MEMBERS_SET', entity: 'SALES_TEAM', entityId: id, newValue: body });

  return ok({ ...result, members: await listTeamMembers(tenantId, id) });
}, { actorTypes: ['TENANT_USER'] });
