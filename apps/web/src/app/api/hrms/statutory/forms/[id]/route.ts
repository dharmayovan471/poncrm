import { PERMISSIONS, updateStatutoryFormApplicabilitySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  deleteStatutoryFormApplicability,
  getStatutoryFormApplicabilityById,
  updateStatutoryFormApplicability,
} from '@/server/services/statutory.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.STATUTORY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getStatutoryFormApplicabilityById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.STATUTORY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateStatutoryFormApplicabilitySchema.parse(await req.json());

  const row = await updateStatutoryFormApplicability(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'STATUTORY_FORM_UPDATE', entity: 'STATUTORY_FORM_APPLICABILITY', entityId: id, newValue: body });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.STATUTORY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteStatutoryFormApplicability(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'STATUTORY_FORM_DELETE', entity: 'STATUTORY_FORM_APPLICABILITY', entityId: id, oldValue: { formCode: removed.formCode } });

  return ok({ message: `${removed.formName} removed.` });
}, { actorTypes: ['TENANT_USER'] });
