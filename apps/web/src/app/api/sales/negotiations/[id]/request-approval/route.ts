import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { requestNegotiationApproval } from '@/server/services/negotiation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.NEGOTIATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const negotiation = await requestNegotiationApproval(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'NEGOTIATION_APPROVAL_REQUESTED', entity: 'NEGOTIATION', entityId: id, newValue: negotiation });

  return ok(negotiation);
}, { actorTypes: ['TENANT_USER'] });
