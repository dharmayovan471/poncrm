import type { NextRequest } from 'next/server';
import { createPurchaseReturnSchema, purchaseReturnListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import {
  createAndPostPurchaseReturn,
  getPurchaseReturnById,
  listPurchaseReturns,
} from '@/server/services/purchase-return.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { runAccountingHook, syncPurchaseReturn } from '@/server/services/accounts/auto-posting.service';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PURCHASE_RETURN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = purchaseReturnListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listPurchaseReturns(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

/** Creating a return posts it to stock in the same transaction, so both permissions are required. */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PURCHASE_RETURN_CREATE);
  requirePermission(PERMISSIONS.PURCHASE_RETURN_POST);
  const tenantId = RequestContext.requireTenantId();
  const body = createPurchaseReturnSchema.parse(await req.json());

  const created = await createAndPostPurchaseReturn(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PURCHASE_RETURN_POST', entity: 'PURCHASE_RETURN', entityId: created.id, newValue: created });

  // Accounts posting runs after the document is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncPurchaseReturn(tenantId, created.id));
  return ok(await getPurchaseReturnById(tenantId, created.id), 201);
}, { actorTypes: ['TENANT_USER'] });
