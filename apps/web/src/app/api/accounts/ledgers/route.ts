import type { NextRequest } from 'next/server';
import { PERMISSIONS, accLedgerListQuerySchema, createAccLedgerSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { createLedger, listLedgers } from '@/server/services/accounts/ledger.service';

export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  return ok(await listLedgers(tenantId, accLedgerListQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  const { tenantId, userId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const body = createAccLedgerSchema.parse(await req.json());
  const ledger = await createLedger(tenantId, body, userId);
  await audit({ action: 'ACC_LEDGER_CREATE', entity: 'ACC_LEDGER', entityId: ledger.id, newValue: ledger });
  return ok(ledger, 201);
}, { actorTypes: ['TENANT_USER'] });
