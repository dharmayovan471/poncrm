import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getPurchaseReturnById } from '@/server/services/purchase-return.service';
import { ok } from '@/lib/http';

/**
 * Read-only. A posted return has already written immutable ledger entries;
 * reversing one would be a fresh inward document, not an edit.
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PURCHASE_RETURN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getPurchaseReturnById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
