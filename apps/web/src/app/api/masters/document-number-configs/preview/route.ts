import { PERMISSIONS, previewDocumentNumberSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { previewDocumentNumber } from '@/server/services/document-numbering.service';
import { ok } from '@/lib/http';

/** No sequence is touched — safe to call on every keystroke while the admin edits a pattern. */
export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.NUMBER_CONFIG_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const body = previewDocumentNumberSchema.parse(await req.json());

  return ok({ preview: await previewDocumentNumber(tenantId, body) });
}, { actorTypes: ['TENANT_USER'] });
