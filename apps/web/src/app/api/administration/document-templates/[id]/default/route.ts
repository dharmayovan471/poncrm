import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { setDefaultTemplate } from '@/server/services/document-template.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Makes this the template offered automatically for its document type (spec §20). */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.DOC_TEMPLATE_SET_DEFAULT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const template = await setDefaultTemplate(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'DOC_TEMPLATE_SET_DEFAULT', entity: 'DOCUMENT_TEMPLATE', entityId: id, newValue: template });

  return ok(template);
}, { actorTypes: ['TENANT_USER'] });
