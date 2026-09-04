import { editFollowUpSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { editFollowUp } from '@/server/services/lead-follow-up.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.FOLLOWUP_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = editFollowUpSchema.parse(await req.json());

  const { before, after } = await editFollowUp(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'FOLLOWUP_EDIT', entity: 'FOLLOWUP', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
