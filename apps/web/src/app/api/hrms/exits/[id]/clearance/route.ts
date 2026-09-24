import { addClearanceItemSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { addClearanceItem } from '@/server/services/exit.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Adds a department to the clearance list after the exit was raised (§43). */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EXIT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = addClearanceItemSchema.parse(await req.json());

  const item = await addClearanceItem(tenantId, id, body);
  await audit({
    action: 'EXIT_CLEARANCE_ADD',
    entity: 'EMPLOYEE_EXIT',
    entityId: id,
    newValue: { department: item.department, description: item.description },
  });

  return ok(item, 201);
}, { actorTypes: ['TENANT_USER'] });
