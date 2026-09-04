import type { NextRequest } from 'next/server';
import { followUpListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listFollowUps } from '@/server/services/lead-follow-up.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.FOLLOWUP_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = followUpListQuerySchema.parse(Object.fromEntries(searchParams));
  const result = await listFollowUps(tenantId, query);
  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
