import { PERMISSIONS, publishTemplateVersionSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { publishTemplateVersion } from '@/server/services/document-template.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Freezes the working draft as the next numbered version (spec §21). */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_PUBLISH);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = publishTemplateVersionSchema.parse(await req.json().catch(() => ({})));

  const version = await publishTemplateVersion(tenantId, id, body.changeNote ?? null, RequestContext.current().userId);
  await audit({
    action: 'DOC_TEMPLATE_PUBLISH',
    entity: 'DOCUMENT_TEMPLATE',
    entityId: id,
    newValue: { versionId: version.id, versionNumber: version.versionNumber },
  });

  return ok(version, 201);
}, { actorTypes: ['TENANT_USER'] });
