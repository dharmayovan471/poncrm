import type { NextRequest } from 'next/server';
import { createRequisitionSchema, requisitionListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createRequisition, listRequisitions } from '@/server/services/requisition.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PR_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = requisitionListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listRequisitions(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PR_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createRequisitionSchema.parse(await req.json());

  const requisition = await createRequisition(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PR_CREATE', entity: 'REQUISITION', entityId: requisition.id, newValue: requisition });

  return ok(requisition, 201);
}, { actorTypes: ['TENANT_USER'] });