import type { NextRequest } from 'next/server';
import { createCustomerSchema, customerListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createCustomer, listCustomers } from '@/server/services/customer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CUSTOMER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = customerListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listCustomers(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CUSTOMER_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createCustomerSchema.parse(await req.json());

  const customer = await createCustomer(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_CREATE', entity: 'CUSTOMER', entityId: customer.id, newValue: customer });

  return ok(customer, 201);
}, { actorTypes: ['TENANT_USER'] });
