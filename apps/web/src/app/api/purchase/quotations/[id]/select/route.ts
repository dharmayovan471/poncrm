import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getQuotationById, selectQuotation } from '@/server/services/quotation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Awards the business to this quotation and rejects its siblings on the same RFQ. */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.QUOTATION_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await selectQuotation(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'QUOTATION_SELECT', entity: 'QUOTATION', entityId: id, oldValue: before, newValue: after });

  return ok(await getQuotationById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });