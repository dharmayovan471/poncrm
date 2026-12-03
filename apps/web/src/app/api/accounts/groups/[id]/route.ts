import { PERMISSIONS, updateAccGroupSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { deleteGroup, updateGroup } from '@/server/services/accounts/ledger.service';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const { id } = await ctx.params;
  const group = await updateGroup(tenantId, id, updateAccGroupSchema.parse(await req.json()));
  await audit({ action: 'ACC_GROUP_UPDATE', entity: 'ACC_GROUP', entityId: id, newValue: group });
  return ok(group);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const { id } = await ctx.params;
  await deleteGroup(tenantId, id);
  await audit({ action: 'ACC_GROUP_DELETE', entity: 'ACC_GROUP', entityId: id });
  return ok({ message: 'Group deleted' });
}, { actorTypes: ['TENANT_USER'] });
