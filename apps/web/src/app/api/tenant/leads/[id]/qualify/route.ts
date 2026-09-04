import { qualifyLeadSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { qualifyLead } from '@/server/services/lead.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_QUALIFY);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = qualifyLeadSchema.parse(await req.json());

  const { before, after } = await qualifyLead(tenantId, id, body.qualificationNotes, RequestContext.current().userId);
  await audit({ action: 'LEAD_QUALIFY', entity: 'LEAD', entityId: id, oldValue: { leadStatusId: before.leadStatusId }, newValue: { leadStatusId: after.leadStatusId } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
