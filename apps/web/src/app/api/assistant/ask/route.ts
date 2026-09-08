import { assistantAskSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { ask } from '@/server/services/assistant/assistant.service';
import { ok } from '@/lib/http';

/**
 * Answers a question from the tenant's own data.
 *
 * The question is routed to one of a fixed set of whitelisted, hand-written
 * queries — it is never turned into SQL, and the tenant is taken from the
 * session rather than the payload.
 */
export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.ASSISTANT_USE);
  const tenantId = RequestContext.requireTenantId();
  const { question } = assistantAskSchema.parse(await req.json());

  return ok(await ask(tenantId, RequestContext.current().userId, question));
}, { actorTypes: ['TENANT_USER'] });
