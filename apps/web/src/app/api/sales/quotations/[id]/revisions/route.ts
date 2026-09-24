import { createQuotationRevisionSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createQuotationRevision, listQuotationRevisions } from '@/server/services/quotation-revision.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SQ_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listQuotationRevisions(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.QUOTATION_REVISION_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createQuotationRevisionSchema.parse(await req.json());

  const revision = await createQuotationRevision(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'QUOTATION_REVISION_CREATE', entity: 'QUOTATION_REVISION', entityId: revision.id, newValue: revision });

  return ok(revision, 201);
}, { actorTypes: ['TENANT_USER'] });
