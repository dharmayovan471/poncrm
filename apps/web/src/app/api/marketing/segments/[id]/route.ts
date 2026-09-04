import { PERMISSIONS, updateSegmentSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteSegment, getSegmentById, updateSegment } from '@/server/services/segment.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SEGMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getSegmentById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SEGMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateSegmentSchema.parse(await req.json());

  const { before, after } = await updateSegment(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SEGMENT_UPDATE', entity: 'SEGMENT', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SEGMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteSegment(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'SEGMENT_DELETE', entity: 'SEGMENT', entityId: id, oldValue: removed });

  return ok({ message: `${removed.name} deleted` });
}, { actorTypes: ['TENANT_USER'] });
