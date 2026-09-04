import { createLeadDocumentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createLeadDocument, listLeadDocuments } from '@/server/services/lead-document.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const documents = await listLeadDocuments(tenantId, id);
  return ok(documents);
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_DOCUMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createLeadDocumentSchema.parse(await req.json());

  const doc = await createLeadDocument(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'LEAD_DOCUMENT_CREATE', entity: 'LEAD', entityId: id, newValue: doc });

  return ok(doc, 201);
}, { actorTypes: ['TENANT_USER'] });
