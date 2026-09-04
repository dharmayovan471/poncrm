import type { NextRequest } from 'next/server';
import { createChartOfAccountSchema, PERMISSIONS, setupMasterListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createChartOfAccount, listChartOfAccounts } from '@/server/services/setup-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.FINANCE_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = setupMasterListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listChartOfAccounts(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.FINANCE_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createChartOfAccountSchema.parse(await req.json());

  const row = await createChartOfAccount(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'CHART_OF_ACCOUNT_CREATE', entity: 'CHART_OF_ACCOUNT', entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
