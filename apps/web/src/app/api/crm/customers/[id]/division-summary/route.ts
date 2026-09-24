import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { divisionSummaryForCustomer, listDivisionsForCustomer } from '@/server/services/customer-division.service';
import { ok } from '@/lib/http';

/** Item 7's Divisions-tab table in one call: every division for this customer, each with its Lead/Opportunity counts. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_DIVISION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id: customerId } = await ctx.params;

  const [divisions, summary] = await Promise.all([
    listDivisionsForCustomer(tenantId, customerId, { customerId, page: 1, pageSize: 200 }),
    divisionSummaryForCustomer(tenantId, customerId),
  ]);

  const items = divisions.items.map((division) => ({
    ...division,
    leadCount: summary.leadsByDivision.get(division.id) ?? 0,
    opportunityCount: summary.oppsByDivision.get(division.id) ?? 0,
    contactCount: summary.contactsByDivision.get(division.id) ?? 0,
  }));

  return ok(items);
}, { actorTypes: ['TENANT_USER'] });
