import { PERMISSIONS, updateContactSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteContact, getContactById, updateContact } from '@/server/services/customer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CONTACT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getContactById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CONTACT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateContactSchema.parse(await req.json());

  const { before, after } = await updateContact(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'CONTACT_UPDATE', entity: 'CONTACT', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CONTACT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteContact(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'CONTACT_DELETE', entity: 'CONTACT', entityId: id, oldValue: removed });

  return ok({ message: `${removed.contactName} deleted` });
}, { actorTypes: ['TENANT_USER'] });
