import { PERMISSIONS, updateTermsSetSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteTermsSet, getTermsSetById, updateTermsSet } from '@/server/services/terms-set.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TERMS_SET_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getTermsSetById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.TERMS_SET_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateTermsSetSchema.parse(await req.json());

  const { before, after } = await updateTermsSet(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'TERMS_SET_UPDATE', entity: 'TERMS_SET', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TERMS_SET_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteTermsSet(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'TERMS_SET_DELETE', entity: 'TERMS_SET', entityId: id, oldValue: removed });

  return ok({ message: `Terms set ${removed.name} deleted` });
}, { actorTypes: ['TENANT_USER'] });
