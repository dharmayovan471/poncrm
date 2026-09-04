import { PERMISSIONS, updateCrmMasterSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  crmMasterEntity,
  deleteCrmMaster,
  getCrmMasterById,
  isCrmMasterType,
  updateCrmMaster,
} from '@/server/services/crm-master.service';
import { audit } from '@/server/services/audit.service';
import { NotFoundError, ok } from '@/lib/http';

export const GET = withAuth<{ type: string; id: string }>(async (_req, ctx) => {
  const { type, id } = await ctx.params;
  if (!isCrmMasterType(type)) throw new NotFoundError('CRM master type');

  requirePermission(PERMISSIONS.CRM_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getCrmMasterById(type, tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ type: string; id: string }>(async (req, ctx) => {
  const { type, id } = await ctx.params;
  if (!isCrmMasterType(type)) throw new NotFoundError('CRM master type');

  requirePermission(PERMISSIONS.CRM_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = updateCrmMasterSchema.parse(await req.json());

  const { before, after } = await updateCrmMaster(type, tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: `${crmMasterEntity(type)}_UPDATE`,
    entity: crmMasterEntity(type),
    entityId: id,
    oldValue: before,
    newValue: after,
  });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ type: string; id: string }>(async (_req, ctx) => {
  const { type, id } = await ctx.params;
  if (!isCrmMasterType(type)) throw new NotFoundError('CRM master type');

  requirePermission(PERMISSIONS.CRM_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();

  const removed = await deleteCrmMaster(type, tenantId, id, RequestContext.current().userId);
  await audit({
    action: `${crmMasterEntity(type)}_DELETE`,
    entity: crmMasterEntity(type),
    entityId: id,
    oldValue: removed,
  });

  return ok({ message: `${removed.name} deleted` });
}, { actorTypes: ['TENANT_USER'] });
