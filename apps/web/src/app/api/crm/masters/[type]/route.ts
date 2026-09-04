import { createCrmMasterSchema, crmMasterListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  createCrmMaster,
  crmMasterEntity,
  isCrmMasterType,
  listCrmMasters,
} from '@/server/services/crm-master.service';
import { audit } from '@/server/services/audit.service';
import { NotFoundError, ok } from '@/lib/http';

/**
 * One route pair serves all ten CRM masters. `type` is checked against a
 * whitelist before it reaches the service, so an arbitrary path segment can
 * never be used to reach a table that was not meant to be exposed here.
 */
export const GET = withAuth<{ type: string }>(async (req, ctx) => {
  const { type } = await ctx.params;
  if (!isCrmMasterType(type)) throw new NotFoundError('CRM master type');

  requirePermission(PERMISSIONS.CRM_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const query = crmMasterListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listCrmMasters(type, tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ type: string }>(async (req, ctx) => {
  const { type } = await ctx.params;
  if (!isCrmMasterType(type)) throw new NotFoundError('CRM master type');

  requirePermission(PERMISSIONS.CRM_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createCrmMasterSchema.parse(await req.json());

  const row = await createCrmMaster(type, tenantId, body, RequestContext.current().userId);
  await audit({
    action: `${crmMasterEntity(type)}_CREATE`,
    entity: crmMasterEntity(type),
    entityId: row.id,
    newValue: row,
  });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
