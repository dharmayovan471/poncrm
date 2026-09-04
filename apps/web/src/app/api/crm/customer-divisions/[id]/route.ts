import { PERMISSIONS, updateCustomerDivisionSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteDivision, getDivisionById, updateDivision } from '@/server/services/customer-division.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_DIVISION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getDivisionById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_DIVISION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateCustomerDivisionSchema.parse(await req.json());

  const { before, after } = await updateDivision(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_DIVISION_UPDATE', entity: 'CUSTOMER_DIVISION', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_DIVISION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteDivision(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_DIVISION_DELETE', entity: 'CUSTOMER_DIVISION', entityId: id, oldValue: removed });

  return ok({ message: `Division ${removed.divisionName} deleted` });
}, { actorTypes: ['TENANT_USER'] });
