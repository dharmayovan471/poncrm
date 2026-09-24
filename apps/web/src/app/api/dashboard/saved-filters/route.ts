import type { NextRequest } from 'next/server';
import { createSavedFilterSchema, savedFilterListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { listSavedFilters, saveFilter } from '@/server/services/saved-filter.service';
import { ok } from '@/lib/http';

/**
 * Named dashboard filter sets — private to the signed-in user, so this needs
 * no permission check beyond being a tenant user; there is nothing here that
 * belongs to anyone else to protect.
 */
export const GET = withAuth(async (req: NextRequest) => {
  const tenantId = RequestContext.requireTenantId();
  const userId = RequestContext.current().userId;
  const { searchParams } = new URL(req.url);
  const { dashboardKey } = savedFilterListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listSavedFilters(tenantId, userId, dashboardKey));
}, { actorTypes: ['TENANT_USER'] });

/** Saving over an existing name replaces it rather than accumulating duplicates. */
export const POST = withAuth(async (req: NextRequest) => {
  const tenantId = RequestContext.requireTenantId();
  const userId = RequestContext.current().userId;
  const body = createSavedFilterSchema.parse(await req.json());
  return ok(await saveFilter(tenantId, userId, body), 201);
}, { actorTypes: ['TENANT_USER'] });
