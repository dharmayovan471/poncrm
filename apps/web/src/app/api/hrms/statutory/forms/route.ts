import type { NextRequest } from 'next/server';
import { createStatutoryFormApplicabilitySchema, PERMISSIONS, statutoryFormApplicabilityQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createStatutoryFormApplicability, listStatutoryFormApplicability } from '@/server/services/statutory.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Which statutory forms/registers apply to this tenant (§2, §11 of the spec):
 * Establishment Type → Applicable Act/Rule → Applicable Form → Effective Date
 * → Report Template → Required Fields. Nothing here is a hardcoded legal
 * assumption — a tenant with no rows configured sees no statutory forms at
 * `/hrms/reports/statutory`, same discipline as `statutoryRates`.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STATUTORY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = statutoryFormApplicabilityQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listStatutoryFormApplicability(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STATUTORY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createStatutoryFormApplicabilitySchema.parse(await req.json());

  const row = await createStatutoryFormApplicability(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'STATUTORY_FORM_CREATE',
    entity: 'STATUTORY_FORM_APPLICABILITY',
    entityId: row.id,
    newValue: { establishmentType: row.establishmentType, formCode: row.formCode, effectiveFrom: row.effectiveFrom },
  });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
