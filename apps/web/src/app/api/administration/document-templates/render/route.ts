import type { NextRequest } from 'next/server';
import { defaultTemplateDefinition, PERMISSIONS, renderTemplateQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  getDefaultTemplate,
  getDocumentTemplateById,
  getTemplateVersionDefinition,
} from '@/server/services/document-template.service';
import { buildTemplateContext } from '@/server/services/template-context.service';
import { renderTemplateHtml } from '@/server/services/template-render.service';
import { ConflictError, ok } from '@/lib/http';

/**
 * Renders one document through a template and returns printable HTML (spec §22).
 *
 * Which design is used, in order of preference:
 *   1. an explicit `versionId` — how a historical document reproduces itself;
 *   2. the named template's published version;
 *   3. the tenant's default template for this document type;
 *   4. the built-in preset, so a tenant that has configured nothing still prints.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_PREVIEW);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const query = renderTemplateQuerySchema.parse(Object.fromEntries(searchParams));

  let definition = null;
  let source = 'BUILT_IN';
  let versionId: string | null = null;
  let versionNumber: number | null = null;
  let templateName: string | null = null;

  if (query.versionId) {
    const version = await getTemplateVersionDefinition(tenantId, query.versionId);
    definition = version.definition;
    source = 'VERSION';
    versionId = version.id;
    versionNumber = version.versionNumber;
  } else if (query.templateId) {
    const template = await getDocumentTemplateById(tenantId, query.templateId);
    if (template.documentType !== query.documentType) {
      throw new ConflictError('That template is for a different document type');
    }
    // Preview falls back to the draft so a design can be checked before it is published.
    if (query.useDraft) {
      definition = template.draftDefinition;
      source = 'DRAFT';
    } else if (template.publishedVersionId) {
      const version = await getTemplateVersionDefinition(tenantId, template.publishedVersionId);
      definition = version.definition;
      versionId = version.id;
      versionNumber = version.versionNumber;
      source = 'PUBLISHED';
    } else {
      definition = template.draftDefinition;
      source = 'DRAFT';
    }
    templateName = template.name;
  } else {
    const fallback = await getDefaultTemplate(tenantId, query.documentType);
    if (fallback?.publishedVersionId) {
      const version = await getTemplateVersionDefinition(tenantId, fallback.publishedVersionId);
      definition = version.definition;
      versionId = version.id;
      versionNumber = version.versionNumber;
      templateName = fallback.name;
      source = 'DEFAULT';
    }
  }

  definition ??= defaultTemplateDefinition(query.documentType);

  const context = await buildTemplateContext(tenantId, query.documentType, query.documentId);
  const html = renderTemplateHtml(definition, context);

  return ok({ html, source, versionId, versionNumber, templateName });
}, { actorTypes: ['TENANT_USER'] });
