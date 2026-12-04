import type { NextRequest } from 'next/server';
import { PERMISSIONS, tdsReportQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { tdsReport } from '@/server/services/accounts/tax.service';

export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_REPORT_VIEW);
  return ok(await tdsReport(tenantId, tdsReportQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });
