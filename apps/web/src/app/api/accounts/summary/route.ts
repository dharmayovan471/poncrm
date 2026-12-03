import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { accountsSummary } from '@/server/services/accounts/report.service';

export const GET = withAuth(async () => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  return ok(await accountsSummary(tenantId));
}, { actorTypes: ['TENANT_USER'] });
