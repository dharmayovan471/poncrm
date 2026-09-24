import { previewDocumentNumberSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requireAnyPermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { anyNumberConfigPermission, previewDocumentNumber } from '@/server/services/document-numbering.service';
import { ok } from '@/lib/http';

/**
 * No sequence is touched — safe to call on every keystroke while the admin
 * edits a pattern. The request carries no docType (pure string assembly from
 * whatever pattern the caller is drafting), so this can only be gated by
 * "has numbering access to some module" — the actual per-module boundary is
 * enforced on the GET/PUT config routes, which do know the docType.
 */
export const POST = withAuth(async (req) => {
  requireAnyPermission(anyNumberConfigPermission());
  const tenantId = RequestContext.requireTenantId();
  const body = previewDocumentNumberSchema.parse(await req.json());

  return ok({ preview: await previewDocumentNumber(tenantId, body) });
}, { actorTypes: ['TENANT_USER'] });
