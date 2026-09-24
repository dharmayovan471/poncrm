import { PERMISSIONS, updateCompanyProfileSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getCompanyHeader, updateCompanyProfile } from '@/server/services/company-header.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** The letterhead printed on Quotations, Sale Orders, Invoices and Proposals — a tenant's own self-service subset of its profile. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.COMPANY_PROFILE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok(await getCompanyHeader(tenantId));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth(async (req) => {
  requirePermission(PERMISSIONS.COMPANY_PROFILE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = updateCompanyProfileSchema.parse(await req.json());

  const updated = await updateCompanyProfile(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'COMPANY_PROFILE_UPDATE', entity: 'TENANT', entityId: tenantId, newValue: body });

  return ok(await getCompanyHeader(tenantId));
}, { actorTypes: ['TENANT_USER'] });
