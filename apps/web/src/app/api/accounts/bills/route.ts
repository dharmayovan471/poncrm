import type { NextRequest } from 'next/server';
import { PERMISSIONS, billListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { listBills } from '@/server/services/accounts/bill.service';

/** A party's open bills, for settling them in a payment/receipt or viewing outstanding. */
export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  return ok(await listBills(tenantId, billListQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });
