import { documentTypeSchema, PERMISSIONS, upsertDocumentNumberConfigSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getDocumentNumberConfig, upsertDocumentNumberConfig } from '@/server/services/document-numbering.service';
import { audit } from '@/server/services/audit.service';
import { NotFoundError, ok } from '@/lib/http';

export const GET = withAuth<{ docType: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.NUMBER_CONFIG_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { docType } = await ctx.params;
  const parsed = documentTypeSchema.safeParse(docType);
  if (!parsed.success) throw new NotFoundError('Document type');

  const config = await getDocumentNumberConfig(tenantId, parsed.data);
  if (!config) throw new NotFoundError('Document number configuration');
  return ok(config);
}, { actorTypes: ['TENANT_USER'] });

export const PUT = withAuth<{ docType: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.NUMBER_CONFIG_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { docType } = await ctx.params;
  const parsedType = documentTypeSchema.safeParse(docType);
  if (!parsedType.success) throw new NotFoundError('Document type');
  const body = upsertDocumentNumberConfigSchema.parse(await req.json());

  const config = await upsertDocumentNumberConfig(tenantId, parsedType.data, body, RequestContext.current().userId);
  await audit({ action: 'DOCUMENT_NUMBER_CONFIG_UPSERT', entity: 'DOCUMENT_NUMBER_CONFIG', entityId: config.id, newValue: config });

  return ok(config);
}, { actorTypes: ['TENANT_USER'] });
