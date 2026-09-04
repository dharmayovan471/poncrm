import { assignLeadSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { assignLead } from '@/server/services/lead.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_ASSIGN);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = assignLeadSchema.parse(await req.json());

  const { before, after } = await assignLead(tenantId, id, body.assignedTo, RequestContext.current().userId);
  await audit({ action: 'LEAD_ASSIGN', entity: 'LEAD', entityId: id, oldValue: { assignedTo: before.assignedTo }, newValue: { assignedTo: after.assignedTo } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
