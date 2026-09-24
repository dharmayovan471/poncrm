import type { NextRequest } from 'next/server';
import { PERMISSIONS, TEMPLATE_DOCUMENT_TYPES, type TemplateDocumentType } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listSelectableTemplates } from '@/server/services/document-template.service';
import { ConflictError, ok } from '@/lib/http';

/**
 * The published templates a user may pick from when printing this document type
 * (spec §19). Gated on preview rather than edit: choosing a template to print
 * with is not the same as being allowed to change one.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_PREVIEW);
  const tenantId = RequestContext.requireTenantId();

  const documentType = new URL(req.url).searchParams.get('documentType') as TemplateDocumentType | null;
  if (!documentType || !TEMPLATE_DOCUMENT_TYPES.includes(documentType)) {
    throw new ConflictError('A valid documentType is required');
  }

  return ok(await listSelectableTemplates(tenantId, documentType));
}, { actorTypes: ['TENANT_USER'] });
