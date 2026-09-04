import { PERMISSIONS, setTenantAdminPasswordSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { setTenantAdminPassword } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_RESET_ADMIN_PASSWORD);
  const { id } = await ctx.params;
  const body = setTenantAdminPasswordSchema.parse(await req.json());

  const admin = await setTenantAdminPassword(id, body.password);
  await audit({ action: 'TENANT_ADMIN_PASSWORD_SET', entity: 'TENANT', entityId: id, newValue: { adminUserId: admin.id } });

  return ok({ message: 'Tenant admin password updated. Their existing sessions have been signed out.' });
}, { actorTypes: ['SUPER_ADMIN'] });
