import type { NextRequest } from 'next/server';
import { generateDocumentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { generateDocument } from '@/server/services/document-generate.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Generates a document for real and stamps the template version onto it
 * (spec §21/§22). POST rather than GET because it writes.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_PREVIEW);
  const tenantId = RequestContext.requireTenantId();
  const body = generateDocumentSchema.parse(await req.json());

  const result = await generateDocument(tenantId, body.documentType, body.documentId, {
    templateId: body.templateId,
    regenerate: body.regenerate,
  });

  // Worth an audit row: it changes which layout the document reprints with.
  if (result.source === 'NEW') {
    await audit({
      action: 'DOCUMENT_TEMPLATE_STAMP',
      entity: body.documentType,
      entityId: body.documentId,
      newValue: { versionId: result.versionId, versionNumber: result.versionNumber, templateName: result.templateName },
    });
  }

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
