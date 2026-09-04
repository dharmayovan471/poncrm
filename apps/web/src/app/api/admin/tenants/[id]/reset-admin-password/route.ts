import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { resetTenantAdminPassword } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_RESET_ADMIN_PASSWORD);
  const { id } = await ctx.params;
  const admin = await resetTenantAdminPassword(id);
  await audit({ action: 'TENANT_RESET_ADMIN_PASSWORD', entity: 'TENANT', entityId: id, newValue: { adminUserId: admin.id } });
  return ok({ message: 'Password reset email sent to the tenant admin.' });
}, { actorTypes: ['SUPER_ADMIN'] });
