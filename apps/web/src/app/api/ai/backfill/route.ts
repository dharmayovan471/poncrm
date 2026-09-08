import { backfillSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { backfill } from '@/server/services/ai/backfill.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Scores records that have never been scored — the "catch up" for a workspace
 * whose dashboard is empty because nobody has browsed the whole book yet.
 *
 * Bounded per call and returns what is left, so the caller loops with feedback
 * instead of holding one request open over thousands of rows.
 */
export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.AI_SETTINGS_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { entityType, max } = backfillSchema.parse(await req.json());

  const outcome = await backfill(tenantId, entityType, max);

  await audit({
    action: 'AI_BACKFILL',
    entity: 'AI_PREDICTION',
    entityId: entityType,
    newValue: outcome,
  });

  return ok(outcome);
}, { actorTypes: ['TENANT_USER'] });
