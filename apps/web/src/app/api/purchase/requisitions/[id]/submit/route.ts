import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getRequisitionById, submitRequisition } from '@/server/services/requisition.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PR_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await submitRequisition(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PR_SUBMIT', entity: 'REQUISITION', entityId: id, oldValue: before, newValue: after });

  return ok(await getRequisitionById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });