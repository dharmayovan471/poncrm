import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { setCurrentFinancialYear } from '@/server/services/financial-year.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FINANCIAL_YEAR_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const fy = await setCurrentFinancialYear(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'FINANCIAL_YEAR_SET_CURRENT', entity: 'FINANCIAL_YEAR', entityId: id, newValue: fy });

  return ok(fy);
}, { actorTypes: ['TENANT_USER'] });
