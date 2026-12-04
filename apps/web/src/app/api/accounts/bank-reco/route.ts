import type { NextRequest } from 'next/server';
import { PERMISSIONS, bankRecoQuerySchema, saveBankRecoSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { getBankReco, saveBankReco } from '@/server/services/accounts/bank-reco.service';

export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_REPORT_VIEW);
  return ok(await getBankReco(tenantId, bankRecoQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/** Saves the bank-statement dates ticked on the reconciliation screen. */
export const PUT = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.VOUCHER_CREATE);
  const body = saveBankRecoSchema.parse(await req.json());
  const result = await saveBankReco(tenantId, body);
  await audit({ action: 'ACC_BANK_RECO_SAVE', entity: 'ACC_VOUCHER_LINE', newValue: result });
  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
