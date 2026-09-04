import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listDocumentNumberConfigs } from '@/server/services/document-numbering.service';
import { ok } from '@/lib/http';

/** Always lists every known document type — one row per DOCUMENT_TYPES value, real or a virtual "unconfigured" default. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.NUMBER_CONFIG_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok(await listDocumentNumberConfigs(tenantId));
}, { actorTypes: ['TENANT_USER'] });
