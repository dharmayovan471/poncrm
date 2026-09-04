import type { NextRequest } from 'next/server';
import { createTransferSchema, transferListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createTransfer, listTransfers } from '@/server/services/stock-transfer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = transferListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listTransfers(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STOCK_TRANSFER);
  const tenantId = RequestContext.requireTenantId();
  const body = createTransferSchema.parse(await req.json());

  const transfer = await createTransfer(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'STOCK_TRANSFER_CREATE', entity: 'STOCK_TRANSFER', entityId: transfer.id, newValue: transfer });

  return ok(transfer, 201);
}, { actorTypes: ['TENANT_USER'] });
