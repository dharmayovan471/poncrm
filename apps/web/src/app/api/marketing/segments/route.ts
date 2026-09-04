import type { NextRequest } from 'next/server';
import { createSegmentSchema, PERMISSIONS, segmentListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createSegment, listSegments } from '@/server/services/segment.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SEGMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = segmentListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listSegments(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SEGMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createSegmentSchema.parse(await req.json());

  const segment = await createSegment(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'SEGMENT_CREATE', entity: 'SEGMENT', entityId: segment.id, newValue: segment });

  return ok(segment, 201);
}, { actorTypes: ['TENANT_USER'] });
