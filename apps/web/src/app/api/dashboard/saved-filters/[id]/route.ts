import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { deleteSavedFilter } from '@/server/services/saved-filter.service';
import { ok } from '@/lib/http';

/** Deletes one of the signed-in user's own saved views. Someone else's reads as missing, not forbidden — it is private, so there is nothing to confirm exists. */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  const tenantId = RequestContext.requireTenantId();
  const userId = RequestContext.current().userId;
  const { id } = await ctx.params;
  await deleteSavedFilter(tenantId, userId, id);
  return ok({ id });
}, { actorTypes: ['TENANT_USER'] });
