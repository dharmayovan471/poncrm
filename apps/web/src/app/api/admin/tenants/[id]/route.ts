import type { NextRequest } from 'next/server';
import { updateTenantSchema } from '@pon/shared';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getTenantById, updateTenant } from '@/server/services/tenant.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_VIEW);
  const { id } = await ctx.params;
  const tenant = await getTenantById(id);
  return ok(tenant);
}, { actorTypes: ['SUPER_ADMIN'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.TENANT_UPDATE);
  const { id } = await ctx.params;
  const body = updateTenantSchema.parse(await req.json());

  const { before, after } = await updateTenant(id, body, RequestContext.current().userId);
  await audit({ action: 'TENANT_UPDATE', entity: 'TENANT', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['SUPER_ADMIN'] });
