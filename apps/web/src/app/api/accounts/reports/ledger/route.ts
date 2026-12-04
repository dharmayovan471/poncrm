import type { NextRequest } from 'next/server';
import { PERMISSIONS, ledgerStatementQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { ledgerStatement } from '@/server/services/accounts/report.service';

export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_REPORT_VIEW);
  return ok(await ledgerStatement(tenantId, ledgerStatementQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });
