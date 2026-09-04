import type { NextRequest } from 'next/server';
import { createSupplierSchema, supplierListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createSupplier, listSuppliers } from '@/server/services/supplier.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SUPPLIER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = supplierListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listSuppliers(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SUPPLIER_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createSupplierSchema.parse(await req.json());

  const supplier = await createSupplier(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'SUPPLIER_CREATE', entity: 'SUPPLIER', entityId: supplier.id, newValue: supplier });

  return ok(supplier, 201);
}, { actorTypes: ['TENANT_USER'] });
