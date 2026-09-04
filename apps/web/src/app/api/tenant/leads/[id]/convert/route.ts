import { convertLeadSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { convertLead } from '@/server/services/lead.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_CONVERT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = convertLeadSchema.parse(await req.json());

  const { before, after } = await convertLead(tenantId, id, body.convertedValue, body.convertedNotes, RequestContext.current().userId);
  await audit({ action: 'LEAD_CONVERT', entity: 'LEAD', entityId: id, oldValue: { leadStatusId: before.leadStatusId }, newValue: { leadStatusId: after.leadStatusId, convertedValue: after.convertedValue } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
