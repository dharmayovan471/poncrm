import type { NextRequest } from 'next/server';
import { PERMISSIONS, accPeriodQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { gstSummary } from '@/server/services/accounts/tax.service';

export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_REPORT_VIEW);
  const { from, to } = accPeriodQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await gstSummary(tenantId, from, to));
}, { actorTypes: ['TENANT_USER'] });
