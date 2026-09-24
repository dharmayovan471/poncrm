import { bulkUpdateEmployeeSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { bulkUpdateEmployees } from '@/server/services/employee.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** PATCH /api/hrms/employees/bulk — the Employee Register's bulk-action bar (Assign Department / Assign Manager / Change Status). */
export const PATCH = withAuth(async (req) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { ids, patch } = bulkUpdateEmployeeSchema.parse(await req.json());

  const result = await bulkUpdateEmployees(tenantId, ids, patch, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_BULK_UPDATE', entity: 'EMPLOYEE', entityId: ids.join(','), oldValue: null, newValue: patch });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
