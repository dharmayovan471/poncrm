import { documentTypeSchema, upsertDocumentNumberConfigSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requireAnyPermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getDocumentNumberConfig, numberConfigPermissionsFor, upsertDocumentNumberConfig } from '@/server/services/document-numbering.service';
import { audit } from '@/server/services/audit.service';
import { NotFoundError, ok } from '@/lib/http';

export const GET = withAuth<{ docType: string }>(async (_req, ctx) => {
  const tenantId = RequestContext.requireTenantId();
  const { docType } = await ctx.params;
  const parsed = documentTypeSchema.safeParse(docType);
  if (!parsed.success) throw new NotFoundError('Document type');
  // Gated per-docType, not by a single flat permission — a CRM-only role's
  // NUMBER_CONFIG_CRM_VIEW unlocks LEAD/OPPORTUNITY/CUSTOMER only.
  requireAnyPermission(numberConfigPermissionsFor(parsed.data, 'VIEW'));

  const config = await getDocumentNumberConfig(tenantId, parsed.data);
  if (!config) throw new NotFoundError('Document number configuration');
  return ok(config);
}, { actorTypes: ['TENANT_USER'] });

export const PUT = withAuth<{ docType: string }>(async (req, ctx) => {
  const tenantId = RequestContext.requireTenantId();
  const { docType } = await ctx.params;
  const parsedType = documentTypeSchema.safeParse(docType);
  if (!parsedType.success) throw new NotFoundError('Document type');
  // Same per-docType gate as GET, at the MANAGE level — this is the actual
  // security boundary: a CRM user's token simply does not contain
  // NUMBER_CONFIG_PURCHASE_MANAGE, so PUT .../PURCHASE_ORDER 403s here
  // regardless of what the UI does or does not show them.
  requireAnyPermission(numberConfigPermissionsFor(parsedType.data, 'MANAGE'));
  const body = upsertDocumentNumberConfigSchema.parse(await req.json());

  const config = await upsertDocumentNumberConfig(tenantId, parsedType.data, body, RequestContext.current().userId);
  await audit({ action: 'DOCUMENT_NUMBER_CONFIG_UPSERT', entity: 'DOCUMENT_NUMBER_CONFIG', entityId: config.id, newValue: config });

  return ok(config);
}, { actorTypes: ['TENANT_USER'] });
