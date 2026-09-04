import { PERMISSIONS, updateFinancialYearSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteFinancialYear, getFinancialYearById, updateFinancialYear } from '@/server/services/financial-year.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FINANCIAL_YEAR_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getFinancialYearById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.FINANCIAL_YEAR_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateFinancialYearSchema.parse(await req.json());

  const { before, after } = await updateFinancialYear(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'FINANCIAL_YEAR_UPDATE', entity: 'FINANCIAL_YEAR', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FINANCIAL_YEAR_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteFinancialYear(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'FINANCIAL_YEAR_DELETE', entity: 'FINANCIAL_YEAR', entityId: id, oldValue: removed });

  return ok({ message: `Financial year ${removed.name} deleted` });
}, { actorTypes: ['TENANT_USER'] });
