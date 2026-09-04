import { updateSalaryComponentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteSalaryComponent, getSalaryComponentById, updateSalaryComponent } from '@/server/services/setup-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.HRMS_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getSalaryComponentById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.HRMS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateSalaryComponentSchema.parse(await req.json());

  const { before, after } = await updateSalaryComponent(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SALARY_COMPONENT_UPDATE', entity: 'SALARY_COMPONENT', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.HRMS_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteSalaryComponent(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'SALARY_COMPONENT_DELETE', entity: 'SALARY_COMPONENT', entityId: id, oldValue: deleted });

  return ok({ message: `${deleted.name} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
