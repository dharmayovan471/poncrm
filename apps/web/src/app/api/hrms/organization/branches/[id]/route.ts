import { updateBranchSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteBranch, getBranchById, updateBranch } from '@/server/services/branch.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.ORG_STRUCTURE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getBranchById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.ORG_STRUCTURE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateBranchSchema.parse(await req.json());

  const { before, after } = await updateBranch(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'BRANCH_UPDATE', entity: 'BRANCH', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.ORG_STRUCTURE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteBranch(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'BRANCH_DELETE', entity: 'BRANCH', entityId: id, oldValue: deleted });

  return ok({ message: `${deleted.name} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
