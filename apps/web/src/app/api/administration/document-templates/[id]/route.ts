import { PERMISSIONS, saveTemplateDraftSchema, updateDocumentTemplateSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  deleteDocumentTemplate,
  getDocumentTemplateById,
  saveTemplateDraft,
  updateDocumentTemplate,
} from '@/server/services/document-template.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getDocumentTemplateById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

/** Renames or re-describes the template. The design is saved through PUT. */
export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateDocumentTemplateSchema.parse(await req.json());

  const template = await updateDocumentTemplate(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'DOC_TEMPLATE_UPDATE', entity: 'DOCUMENT_TEMPLATE', entityId: id, newValue: template });

  return ok(template);
}, { actorTypes: ['TENANT_USER'] });

/** Saves the designer's working draft. Published versions are untouched. */
export const PUT = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = saveTemplateDraftSchema.parse(await req.json());

  const version = await saveTemplateDraft(tenantId, id, body.definition, body.changeNote ?? null, RequestContext.current().userId);
  await audit({ action: 'DOC_TEMPLATE_DRAFT_SAVE', entity: 'DOCUMENT_TEMPLATE', entityId: id, newValue: { versionId: version.id } });

  return ok(version);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const template = await deleteDocumentTemplate(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'DOC_TEMPLATE_DELETE', entity: 'DOCUMENT_TEMPLATE', entityId: id, oldValue: template });

  return ok({ id });
}, { actorTypes: ['TENANT_USER'] });
