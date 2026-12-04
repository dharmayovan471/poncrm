import type { NextRequest } from 'next/server';
import { PERMISSIONS, createAccGroupSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { createGroup, listGroups } from '@/server/services/accounts/ledger.service';

export const GET = withAuth(async () => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  return ok(await listGroups(tenantId));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  const { tenantId, userId } = await scope(PERMISSIONS.ACCOUNTS_MASTER_MANAGE);
  const body = createAccGroupSchema.parse(await req.json());
  const group = await createGroup(tenantId, body, userId);
  await audit({ action: 'ACC_GROUP_CREATE', entity: 'ACC_GROUP', entityId: group.id, newValue: group });
  return ok(group, 201);
}, { actorTypes: ['TENANT_USER'] });
