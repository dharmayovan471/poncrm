import { PERMISSIONS, updateCurrencySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteCurrency, getCurrencyById, updateCurrency } from '@/server/services/currency.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CURRENCY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getCurrencyById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CURRENCY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateCurrencySchema.parse(await req.json());

  const { before, after } = await updateCurrency(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'CURRENCY_UPDATE', entity: 'CURRENCY', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CURRENCY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteCurrency(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'CURRENCY_DELETE', entity: 'CURRENCY', entityId: id, oldValue: removed });

  return ok({ message: `Currency ${removed.code} deleted` });
}, { actorTypes: ['TENANT_USER'] });
