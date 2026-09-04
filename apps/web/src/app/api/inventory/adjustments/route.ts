import type { NextRequest } from 'next/server';
import { adjustmentListQuerySchema, createAdjustmentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createAdjustment, listAdjustments } from '@/server/services/stock-adjustment.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = adjustmentListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listAdjustments(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_ADJUST);
  const tenantId = RequestContext.requireTenantId();
  const body = createAdjustmentSchema.parse(await req.json());

  const adjustment = await createAdjustment(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'STOCK_ADJUSTMENT_CREATE', entity: 'STOCK_ADJUSTMENT', entityId: adjustment.id, newValue: adjustment });

  return ok(adjustment, 201);
}, { actorTypes: ['TENANT_USER'] });
