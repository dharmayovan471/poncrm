import { createLeadDocumentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createOpportunityDocument, listOpportunityDocuments } from '@/server/services/lead-document.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** A deal's own document list — the same metadata-plus-URL shape the Lead's Documents tab uses. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listOpportunityDocuments(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createLeadDocumentSchema.parse(await req.json());

  const doc = await createOpportunityDocument(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'OPPORTUNITY_DOCUMENT_CREATE', entity: 'OPPORTUNITY', entityId: id, newValue: doc });

  return ok(doc, 201);
}, { actorTypes: ['TENANT_USER'] });
