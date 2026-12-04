import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { voucherPrintData } from '@/server/services/accounts/report.service';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  const { id } = await ctx.params;
  return ok(await voucherPrintData(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
