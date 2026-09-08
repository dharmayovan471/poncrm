import { createBranchSchema, setupMasterListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createBranch, listBranches } from '@/server/services/branch.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req) => {
  requirePermission(PERMISSIONS.ORG_STRUCTURE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = setupMasterListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listBranches(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.ORG_STRUCTURE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createBranchSchema.parse(await req.json());

  const row = await createBranch(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'BRANCH_CREATE', entity: 'BRANCH', entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
