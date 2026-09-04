import type { NextRequest } from 'next/server';
import { createFinancialYearSchema, financialYearListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createFinancialYear, listFinancialYears } from '@/server/services/financial-year.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.FINANCIAL_YEAR_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = financialYearListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listFinancialYears(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.FINANCIAL_YEAR_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createFinancialYearSchema.parse(await req.json());

  const fy = await createFinancialYear(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'FINANCIAL_YEAR_CREATE', entity: 'FINANCIAL_YEAR', entityId: fy.id, newValue: fy });

  return ok(fy, 201);
}, { actorTypes: ['TENANT_USER'] });
