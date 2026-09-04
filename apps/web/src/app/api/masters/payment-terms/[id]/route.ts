import { PERMISSIONS, updatePaymentTermSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deletePaymentTerm, getPaymentTermById, updatePaymentTerm } from '@/server/services/currency.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYMENT_TERM_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getPaymentTermById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PAYMENT_TERM_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updatePaymentTermSchema.parse(await req.json());

  const { before, after } = await updatePaymentTerm(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PAYMENT_TERM_UPDATE', entity: 'PAYMENT_TERM', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYMENT_TERM_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deletePaymentTerm(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PAYMENT_TERM_DELETE', entity: 'PAYMENT_TERM', entityId: id, oldValue: removed });

  return ok({ message: `Payment term ${removed.code} deleted` });
}, { actorTypes: ['TENANT_USER'] });
