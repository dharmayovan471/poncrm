import type { NextRequest } from 'next/server';
import { createTermsSetSchema, PERMISSIONS, termsSetListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createTermsSet, listTermsSets } from '@/server/services/terms-set.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.TERMS_SET_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = termsSetListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listTermsSets(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.TERMS_SET_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createTermsSetSchema.parse(await req.json());

  const set = await createTermsSet(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'TERMS_SET_CREATE', entity: 'TERMS_SET', entityId: set.id, newValue: set });

  return ok(set, 201);
}, { actorTypes: ['TENANT_USER'] });
