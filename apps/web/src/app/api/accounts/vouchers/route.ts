import type { NextRequest } from 'next/server';
import { PERMISSIONS, dayBookQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { dayBook } from '@/server/services/accounts/report.service';

/** Day Book: every voucher in a period. */
export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_REPORT_VIEW);
  return ok(await dayBook(tenantId, dayBookQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });
