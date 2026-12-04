import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { postPendingDocuments } from '@/server/services/accounts/auto-posting.service';

/** Posts every Purchase/Sales document on or after the books start date that has no voucher yet. */
export const POST = withAuth(async () => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const result = await postPendingDocuments(tenantId);
  await audit({ action: 'ACC_POST_PENDING', entity: 'ACC_SETTINGS', entityId: tenantId, newValue: result });
  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
