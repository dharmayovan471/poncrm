import { PERMISSIONS, updateAccLedgerSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { deleteLedger, updateLedger } from '@/server/services/accounts/ledger.service';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  const { tenantId, userId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const { id } = await ctx.params;
  const ledger = await updateLedger(tenantId, id, updateAccLedgerSchema.parse(await req.json()), userId);
  await audit({ action: 'ACC_LEDGER_UPDATE', entity: 'ACC_LEDGER', entityId: id, newValue: ledger });
  return ok(ledger);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  const { tenantId, userId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const { id } = await ctx.params;
  await deleteLedger(tenantId, id, userId);
  await audit({ action: 'ACC_LEDGER_DELETE', entity: 'ACC_LEDGER', entityId: id });
  return ok({ message: 'Ledger deleted' });
}, { actorTypes: ['TENANT_USER'] });
