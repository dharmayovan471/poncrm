import { PERMISSIONS, reorderCrmMasterSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { crmMasterEntity, isCrmMasterType, reorderCrmMaster } from '@/server/services/crm-master.service';
import { audit } from '@/server/services/audit.service';
import { NotFoundError, ok } from '@/lib/http';

/**
 * Applies a whole ordering at once. Dragging one stage shifts the others, so
 * sending them one at a time would leave the list briefly inconsistent and
 * could fail halfway.
 */
export const POST = withAuth<{ type: string }>(async (req, ctx) => {
  const { type } = await ctx.params;
  if (!isCrmMasterType(type)) throw new NotFoundError('CRM master type');

  requirePermission(PERMISSIONS.CRM_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = reorderCrmMasterSchema.parse(await req.json());

  const result = await reorderCrmMaster(type, tenantId, body, RequestContext.current().userId);
  await audit({
    action: `${crmMasterEntity(type)}_REORDER`,
    entity: crmMasterEntity(type),
    entityId: type,
    newValue: body,
  });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
