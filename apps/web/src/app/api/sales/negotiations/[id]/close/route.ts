import { z } from 'zod';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { closeNegotiation } from '@/server/services/negotiation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

const closeSchema = z.object({ remarks: z.string().max(2000).optional() });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.NEGOTIATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = closeSchema.parse(await req.json());

  const negotiation = await closeNegotiation(tenantId, id, body.remarks, RequestContext.current().userId);
  await audit({ action: 'NEGOTIATION_CLOSE', entity: 'NEGOTIATION', entityId: id, newValue: negotiation });

  return ok(negotiation);
}, { actorTypes: ['TENANT_USER'] });
