import type { NextRequest } from 'next/server';
import { PERMISSIONS, asOfQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { balanceSheet } from '@/server/services/accounts/report.service';

export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_REPORT_VIEW);
  const { asOf } = asOfQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await balanceSheet(tenantId, asOf));
}, { actorTypes: ['TENANT_USER'] });
