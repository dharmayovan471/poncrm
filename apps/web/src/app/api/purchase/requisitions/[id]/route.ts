import { updateRequisitionSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteRequisition, getRequisitionById, updateRequisition } from '@/server/services/requisition.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PR_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getRequisitionById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PR_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateRequisitionSchema.parse(await req.json());

  const { before, after } = await updateRequisition(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PR_UPDATE', entity: 'REQUISITION', entityId: id, oldValue: before, newValue: after });

  return ok(await getRequisitionById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PR_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteRequisition(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PR_DELETE', entity: 'REQUISITION', entityId: id, oldValue: deleted });

  return ok({ message: `Requisition ${deleted.prNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });