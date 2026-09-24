import { decideClearanceSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideClearance } from '@/server/services/exit.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Sign-off by a department, or its refusal (§43).
 *
 * Blocking is the point of the list: while any item is blocked the settlement
 * can still be computed, but it cannot be approved.
 */
export const PATCH = withAuth<{ id: string; itemId: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EXIT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id, itemId } = await ctx.params;
  const body = decideClearanceSchema.parse(await req.json());

  const result = await decideClearance(tenantId, id, itemId, body, RequestContext.current().userId);
  await audit({
    action: `EXIT_CLEARANCE_${body.status}`,
    entity: 'EMPLOYEE_EXIT',
    entityId: id,
    newValue: {
      itemId,
      status: body.status,
      recoveryAmount: body.recoveryAmount,
      remarks: body.remarks,
      allCleared: result.allCleared,
    },
  });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
