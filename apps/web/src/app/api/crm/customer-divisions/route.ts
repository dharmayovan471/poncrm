import type { NextRequest } from 'next/server';
import { createCustomerDivisionSchema, customerDivisionListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createDivision, listDivisionsForCustomer } from '@/server/services/customer-division.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CUSTOMER_DIVISION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = customerDivisionListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listDivisionsForCustomer(tenantId, query.customerId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CUSTOMER_DIVISION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createCustomerDivisionSchema.parse(await req.json());

  const division = await createDivision(tenantId, body.customerId, body, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_DIVISION_CREATE', entity: 'CUSTOMER_DIVISION', entityId: division.id, newValue: division });

  return ok(division, 201);
}, { actorTypes: ['TENANT_USER'] });
