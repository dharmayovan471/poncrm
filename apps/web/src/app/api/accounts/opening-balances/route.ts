import type { NextRequest } from 'next/server';
import { PERMISSIONS, saveOpeningBalancesSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { listOpeningBalances, saveOpeningBalances } from '@/server/services/accounts/ledger.service';

export const GET = withAuth(async () => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  return ok(await listOpeningBalances(tenantId));
}, { actorTypes: ['TENANT_USER'] });

export const PUT = withAuth(async (req: NextRequest) => {
  const { tenantId, userId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const body = saveOpeningBalancesSchema.parse(await req.json());
  const result = await saveOpeningBalances(tenantId, body, userId);
  await audit({ action: 'ACC_OPENING_BALANCES_SAVE', entity: 'ACC_LEDGER', entityId: tenantId, newValue: { rows: body.rows.length } });
  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
