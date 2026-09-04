import type { NextRequest } from 'next/server';
import { createProductSchema, productListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createProduct, listProducts } from '@/server/services/product.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PRODUCT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = productListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listProducts(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PRODUCT_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createProductSchema.parse(await req.json());

  const product = await createProduct(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PRODUCT_CREATE', entity: 'PRODUCT', entityId: product.id, newValue: product });

  return ok(product, 201);
}, { actorTypes: ['TENANT_USER'] });
