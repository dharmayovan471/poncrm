import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getUninvoicedDeliveries } from '@/server/services/sales-invoice.service';
import { ok } from '@/lib/http';

/** Posted deliveries with no invoice yet — the "still to be billed" worklist. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.SI_CREATE);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getUninvoicedDeliveries(tenantId));
}, { actorTypes: ['TENANT_USER'] });
