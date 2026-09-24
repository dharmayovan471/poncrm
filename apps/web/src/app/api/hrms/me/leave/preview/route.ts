import type { NextRequest } from 'next/server';
import { applySelfLeaveSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { previewSelfLeave } from '@/server/services/self-service.service';
import { ok } from '@/lib/http';

/**
 * What a request would cost, before committing to it.
 *
 * Worth its own call: the sandwich rule means a Friday-to-Monday request can
 * charge four days rather than two, and finding that out after submitting is
 * how people end up withdrawing requests.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const body = applySelfLeaveSchema.parse(await req.json());
  return ok(await previewSelfLeave(tenantId, body));
}, { actorTypes: ['TENANT_USER'] });
