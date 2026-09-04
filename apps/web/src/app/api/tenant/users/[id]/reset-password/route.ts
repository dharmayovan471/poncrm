import { PERMISSIONS, resetTenantUserPasswordSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { resetUserPassword } from '@/server/services/user-admin.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** An administrator setting someone else's password — never returns or logs the value. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.USER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = resetTenantUserPasswordSchema.parse(await req.json());

  await resetUserPassword(tenantId, id, body);
  await audit({ action: 'USER_PASSWORD_RESET', entity: 'USER', entityId: id });

  return ok({ message: 'Password reset' });
}, { actorTypes: ['TENANT_USER'] });
