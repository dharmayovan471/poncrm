import { and, eq, isNull } from 'drizzle-orm';
import { aiFeedbackSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { aiFeedback, aiPredictions, db } from '@/server/db';
import { assertEntityInTenant } from '@/server/services/ai/prediction.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** "Was this prediction right?" — collected now so a later retrain has ground truth to learn from. */
export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.AI_FEEDBACK_SUBMIT);
  const tenantId = RequestContext.requireTenantId();
  const body = aiFeedbackSchema.parse(await req.json());
  const userId = RequestContext.current().userId;

  // The entity id comes straight from the client. Without this, a caller could
  // file feedback against another tenant's record — which a later retrain would
  // then consume as ground truth.
  await assertEntityInTenant(tenantId, body.entityType, body.entityId);

  // Attach to the live prediction if there is one, but never refuse the
  // feedback just because the prediction has since been superseded.
  const [live] = await db
    .select({ id: aiPredictions.id })
    .from(aiPredictions)
    .where(
      and(
        eq(aiPredictions.tenantId, tenantId),
        eq(aiPredictions.entityType, body.entityType),
        eq(aiPredictions.entityId, body.entityId),
        isNull(aiPredictions.expiresAt),
      ),
    )
    .limit(1);

  const [row] = await db
    .insert(aiFeedback)
    .values({
      tenantId,
      predictionId: live?.id,
      entityType: body.entityType,
      entityId: body.entityId,
      userId,
      verdict: body.verdict,
      comment: body.comment,
    })
    .returning();

  await audit({ action: 'AI_FEEDBACK', entity: 'AI_PREDICTION', entityId: body.entityId, newValue: { verdict: body.verdict } });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
