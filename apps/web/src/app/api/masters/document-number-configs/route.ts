import { withAuth } from '@/server/middleware/with-auth';
import { hasPermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listDocumentNumberConfigs, numberConfigPermissionsFor } from '@/server/services/document-numbering.service';
import { ForbiddenError, ok } from '@/lib/http';

/**
 * Lists every document type the caller can VIEW — a CRM-only role sees only
 * LEAD/OPPORTUNITY/CUSTOMER (etc.), never another module's prefixes or
 * numbering pattern. Filtered server-side (not just hidden in the UI): the
 * response itself never contains a module the caller lacks permission for.
 */
export const GET = withAuth(async () => {
  const tenantId = RequestContext.requireTenantId();
  const all = await listDocumentNumberConfigs(tenantId);
  const visible = all.filter((row) => numberConfigPermissionsFor(row.docType, 'VIEW').some((code) => hasPermission(code)));
  if (visible.length === 0) throw new ForbiddenError('NUMBER_CONFIG_VIEW');
  return ok(visible);
}, { actorTypes: ['TENANT_USER'] });
