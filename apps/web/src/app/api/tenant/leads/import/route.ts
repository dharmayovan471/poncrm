import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { importLeadsFromCsv } from '@/server/services/lead-import.service';
import { audit } from '@/server/services/audit.service';
import { HttpError, ok } from '@/lib/http';

/** POST /api/tenant/leads/import — multipart form with a single `file` field (CSV, header row using Export's own column names). */
export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.LEAD_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const store = RequestContext.current();

  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw new HttpError(400, 'A CSV file is required', 'BAD_REQUEST');

  const text = await file.text();
  const result = await importLeadsFromCsv(tenantId, text, store.userId);
  await audit({ action: 'LEAD_IMPORT', entity: 'LEAD', entityId: null, oldValue: null, newValue: { imported: result.imported, failed: result.failed } });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
