import type { NextRequest } from 'next/server';
import { createGrnSchema, grnListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createAndPostGrn, getGrnById, listGrns } from '@/server/services/grn.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.GRN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = grnListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listGrns(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Creating a GRN posts it to stock in the same transaction, so this endpoint
 * requires GRN_POST as well as GRN_CREATE — receiving goods and moving
 * inventory are inseparable here.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.GRN_CREATE);
  requirePermission(PERMISSIONS.GRN_POST);
  const tenantId = RequestContext.requireTenantId();
  const body = createGrnSchema.parse(await req.json());

  const { grn, purchaseOrder } = await createAndPostGrn(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'GRN_POST',
    entity: 'GRN',
    entityId: grn.id,
    newValue: { grn, purchaseOrderStatus: purchaseOrder.status },
  });

  return ok(await getGrnById(tenantId, grn.id), 201);
}, { actorTypes: ['TENANT_USER'] });
