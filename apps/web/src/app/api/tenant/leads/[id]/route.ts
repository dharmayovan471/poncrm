import { updateLeadSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteLead, getLeadById, updateLead } from '@/server/services/lead.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const lead = await getLeadById(tenantId, id);
  return ok(lead);
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateLeadSchema.parse(await req.json());

  const { before, after } = await updateLead(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'LEAD_UPDATE', entity: 'LEAD', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteLead(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'LEAD_DELETE', entity: 'LEAD', entityId: id, oldValue: { deletedAt: null }, newValue: { deletedAt: new Date() } });

  return ok({ message: `Lead ${deleted.leadNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
