import { updateBusinessTypeSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { getTenantById, updateTenantBusinessType } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  const tenantId = RequestContext.requireTenantId();
  const tenant = await getTenantById(tenantId);
  return ok({ businessType: tenant.businessType });
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth(async (req) => {
  const tenantId = RequestContext.requireTenantId();
  const body = updateBusinessTypeSchema.parse(await req.json());

  const updated = await updateTenantBusinessType(tenantId, RequestContext.current().userId, body);
  await audit({ action: 'TENANT_BUSINESS_TYPE_UPDATE', entity: 'TENANT', entityId: tenantId, newValue: { businessType: updated.businessType } });

  return ok({ businessType: updated.businessType });
}, { actorTypes: ['TENANT_USER'] });
