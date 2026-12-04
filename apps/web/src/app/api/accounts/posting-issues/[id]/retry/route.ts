import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { retryIssue } from '@/server/services/accounts/auto-posting.service';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const { id } = await ctx.params;
  return ok(await retryIssue(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
