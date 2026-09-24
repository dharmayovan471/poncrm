import type { NextRequest } from 'next/server';
import { createShiftSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createShift, listShifts } from '@/server/services/shift.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Shifts, with their timings (spec §25).
 *
 * Not served by the generic master endpoint: a shift carries start/end times,
 * grace periods and a weekly-off pattern, and the generic drawer would only
 * ever edit its name.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SHIFT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const includeInactive = new URL(req.url).searchParams.get('includeInactive') === 'true';
  return ok({ items: await listShifts(tenantId, includeInactive) });
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SHIFT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createShiftSchema.parse(await req.json());

  const shift = await createShift(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'SHIFT_CREATE', entity: 'SHIFT', entityId: shift.id, newValue: shift });

  return ok(shift, 201);
}, { actorTypes: ['TENANT_USER'] });
