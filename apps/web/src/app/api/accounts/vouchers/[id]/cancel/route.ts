import { PERMISSIONS, accCancelSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { getVoucher } from '@/server/services/accounts/report.service';
import { cancelManualVoucher } from '@/server/services/accounts/voucher.service';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  const { tenantId } = await scope(PERMISSIONS.VOUCHER_CANCEL);
  const { id } = await ctx.params;
  const body = accCancelSchema.parse(await req.json());
  await cancelManualVoucher(tenantId, id, body.reason);
  await audit({ action: 'ACC_VOUCHER_CANCEL', entity: 'ACC_VOUCHER', entityId: id, newValue: body });
  return ok(await getVoucher(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
