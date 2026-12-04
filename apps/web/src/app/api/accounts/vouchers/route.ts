import type { NextRequest } from 'next/server';
import { PERMISSIONS, createVoucherSchema, dayBookQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { dayBook, getVoucher } from '@/server/services/accounts/report.service';
import { createManualVoucher } from '@/server/services/accounts/voucher.service';

/** Day Book: every voucher in a period. */
export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_REPORT_VIEW);
  return ok(await dayBook(tenantId, dayBookQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/** A hand-entered payment, receipt, contra, journal, debit note or credit note. */
export const POST = withAuth(async (req: NextRequest) => {
  const { tenantId, userId } = await scope(PERMISSIONS.VOUCHER_CREATE);
  const body = createVoucherSchema.parse(await req.json());
  const voucher = await createManualVoucher(tenantId, body, userId);
  await audit({ action: 'ACC_VOUCHER_CREATE', entity: 'ACC_VOUCHER', entityId: voucher.id, newValue: body });
  return ok(await getVoucher(tenantId, voucher.id), 201);
}, { actorTypes: ['TENANT_USER'] });
