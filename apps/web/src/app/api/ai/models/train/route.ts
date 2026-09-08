import { PERMISSIONS, trainModelSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { clearModelCache, trainModel } from '@/server/services/ai/model.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Trains this tenant's model on its own closed records.
 *
 * Runs inline rather than on a queue because there is no queue in this codebase
 * and the datasets involved are small (hundreds of rows, a 12-unit net). A
 * refusal for want of data is a normal 200 response carrying the reason, not an
 * error — "not enough history yet" is information, not a failure.
 */
export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.AI_MODEL_TRAIN);
  const tenantId = RequestContext.requireTenantId();
  const body = trainModelSchema.parse(await req.json());
  const userId = RequestContext.current().userId;

  const outcome = await trainModel(tenantId, body.modelType, userId);
  clearModelCache();

  await audit({
    action: 'AI_MODEL_TRAIN',
    entity: 'AI_MODEL',
    entityId: outcome.modelVersionId ?? body.modelType,
    newValue: { modelType: body.modelType, gateResult: outcome.gateResult, message: outcome.message, metrics: outcome.metrics },
  });

  return ok(outcome);
}, { actorTypes: ['TENANT_USER'] });
