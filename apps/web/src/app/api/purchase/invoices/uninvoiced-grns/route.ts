import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getUninvoicedGrns } from '@/server/services/purchase-invoice.service';
import { ok } from '@/lib/http';

/** Posted receipts with no invoice yet — the "still to be billed" worklist. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.INVOICE_CREATE);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getUninvoicedGrns(tenantId));
}, { actorTypes: ['TENANT_USER'] });