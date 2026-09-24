import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { resolvePrice } from '@/server/services/pricing.service';
import { ok } from '@/lib/http';

/**
 * The price this customer is entitled to for this product at this quantity,
 * with its provenance. Used by the quotation and sale-order forms to prefill a
 * rate, so what the salesperson sees is the same figure the server will hold
 * them to.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SO_VIEW);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const productId = searchParams.get('productId');
  if (!productId) return ok({ error: 'productId is required' }, 400);

  const quantityParam = searchParams.get('quantity');
  const resolved = await resolvePrice(tenantId, {
    productId,
    customerId: searchParams.get('customerId') ?? undefined,
    quantity: quantityParam ? Number(quantityParam) : undefined,
    onDate: searchParams.get('onDate') ?? undefined,
  });

  return ok(resolved);
}, { actorTypes: ['TENANT_USER'] });
