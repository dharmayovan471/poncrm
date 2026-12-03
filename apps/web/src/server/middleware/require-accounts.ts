import type { PermissionCode } from '@pon/shared';
import { RequestContext } from '../context/request-context';
import { requireAccountsModule } from '../services/accounts/setup.service';
import { requirePermission } from './require-permission';

/**
 * Accounts API guard: the user needs the permission AND the tenant needs the
 * Accounts module switched on by the super admin.
 */
export async function accountsScope(permission: PermissionCode) {
  requirePermission(permission);
  const tenantId = RequestContext.requireTenantId();
  await requireAccountsModule(tenantId);
  return { tenantId, userId: RequestContext.current().userId };
}
