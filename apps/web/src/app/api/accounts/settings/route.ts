import type { NextRequest } from 'next/server';
import { PERMISSIONS, updateAccSettingsSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { getAccountsSettings, updateAccountsSettings } from '@/server/services/accounts/setup.service';

export const GET = withAuth(async () => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  return ok(await getAccountsSettings(tenantId));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth(async (req: NextRequest) => {
  const { tenantId, userId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const body = updateAccSettingsSchema.parse(await req.json());
  const after = await updateAccountsSettings(tenantId, body, userId);
  await audit({ action: 'ACC_SETTINGS_UPDATE', entity: 'ACC_SETTINGS', entityId: tenantId, newValue: body });
  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
