import { PERMISSIONS, updateExchangeRateSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteExchangeRate, updateExchangeRate } from '@/server/services/currency.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EXCHANGE_RATE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateExchangeRateSchema.parse(await req.json());

  const { before, after } = await updateExchangeRate(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'EXCHANGE_RATE_UPDATE', entity: 'EXCHANGE_RATE', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EXCHANGE_RATE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteExchangeRate(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'EXCHANGE_RATE_DELETE', entity: 'EXCHANGE_RATE', entityId: id, oldValue: removed });

  return ok({ message: 'Exchange rate deleted' });
}, { actorTypes: ['TENANT_USER'] });
