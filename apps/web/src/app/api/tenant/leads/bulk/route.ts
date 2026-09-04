import { bulkUpdateLeadSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { bulkUpdateLeads } from '@/server/services/lead.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** PATCH /api/tenant/leads/bulk — the list's bulk-action bar (Assign Owner / Change Status / Change Priority). */
export const PATCH = withAuth(async (req) => {
  requirePermission(PERMISSIONS.LEAD_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { ids, patch } = bulkUpdateLeadSchema.parse(await req.json());

  const result = await bulkUpdateLeads(tenantId, ids, patch, RequestContext.current().userId);
  await audit({ action: 'LEAD_BULK_UPDATE', entity: 'LEAD', entityId: ids.join(','), oldValue: null, newValue: patch });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
