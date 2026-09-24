import type { NextRequest } from 'next/server';
import { PERMISSIONS, previewLeaveSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { previewLeave } from '@/server/services/leave.service';
import { ok } from '@/lib/http';

/**
 * What a request would cost, and which policy rules it would break.
 *
 * Returns the violations rather than refusing, so the form can explain the
 * problem while the user is still editing. The same rules are enforced for real
 * when the request is actually submitted.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const body = previewLeaveSchema.parse(await req.json());
  return ok(await previewLeave(tenantId, body));
}, { actorTypes: ['TENANT_USER'] });
