import { PERMISSIONS, updateCustomerSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteCustomer, getCustomerById, updateCustomer } from '@/server/services/customer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getCustomerById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateCustomerSchema.parse(await req.json());

  const { before, after } = await updateCustomer(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_UPDATE', entity: 'CUSTOMER', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteCustomer(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_DELETE', entity: 'CUSTOMER', entityId: id, oldValue: removed });

  return ok({ message: `${removed.customerName} deleted` });
}, { actorTypes: ['TENANT_USER'] });
