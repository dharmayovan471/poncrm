import { PERMISSIONS, setLastVisitedStepSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLastVisitedStep, setLastVisitedStep } from '@/server/services/setup-progress.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.SETUP_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok({ step: await getLastVisitedStep(tenantId) });
}, { actorTypes: ['TENANT_USER'] });

export const PUT = withAuth(async (req) => {
  requirePermission(PERMISSIONS.SETUP_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const body = setLastVisitedStepSchema.parse(await req.json());
  await setLastVisitedStep(tenantId, body.step);
  return ok({ step: body.step });
}, { actorTypes: ['TENANT_USER'] });
