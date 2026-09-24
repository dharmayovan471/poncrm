import type { NextRequest } from 'next/server';
import { createDocumentTemplateSchema, documentTemplateListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createDocumentTemplate, listDocumentTemplates } from '@/server/services/document-template.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = documentTemplateListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listDocumentTemplates(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createDocumentTemplateSchema.parse(await req.json());

  const template = await createDocumentTemplate(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'DOC_TEMPLATE_CREATE', entity: 'DOCUMENT_TEMPLATE', entityId: template.id, newValue: template });

  return ok(template, 201);
}, { actorTypes: ['TENANT_USER'] });
