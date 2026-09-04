import { updateRfqSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteRfq, getRfqById, updateRfq } from '@/server/services/rfq.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.RFQ_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getRfqById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.RFQ_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateRfqSchema.parse(await req.json());

  const { before, after } = await updateRfq(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'RFQ_UPDATE', entity: 'RFQ', entityId: id, oldValue: before, newValue: after });

  return ok(await getRfqById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.RFQ_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteRfq(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'RFQ_DELETE', entity: 'RFQ', entityId: id, oldValue: deleted });

  return ok({ message: `RFQ ${deleted.rfqNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });