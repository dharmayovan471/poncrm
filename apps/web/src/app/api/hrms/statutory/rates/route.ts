import type { NextRequest } from 'next/server';
import { createStatutoryRateSchema, PERMISSIONS, STATUTORY_TYPES } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createRate, listRates, type StatutoryType } from '@/server/services/statutory.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * PF, ESI, PT, TDS and LWF rates (§31).
 *
 * Nothing here ships with a value. Rates, ceilings and slabs differ by state
 * and change by legislation, so they are data a tenant enters — and they are
 * effective-dated, so re-running an earlier month uses that month's rates.
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STATUTORY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const raw = new URL(req.url).searchParams.get('type');
  const type = STATUTORY_TYPES.includes(raw as StatutoryType) ? (raw as StatutoryType) : undefined;
  return ok({ items: await listRates(tenantId, type) });
}, { actorTypes: ['TENANT_USER'] });

/**
 * Records a new rate, closing the one it replaces.
 *
 * There is no PATCH: a rate is never edited once payslips have been issued
 * against it. A change is a new row from a new effective date, and the previous
 * one is kept so those payslips continue to reconcile.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.STATUTORY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createStatutoryRateSchema.parse(await req.json());

  const rate = await createRate(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'STATUTORY_RATE_CREATE',
    entity: 'STATUTORY_RATE',
    entityId: rate.id,
    newValue: {
      statutoryType: rate.statutoryType,
      stateCode: rate.stateCode,
      effectiveFrom: rate.effectiveFrom,
      employeeRate: rate.employeeRate,
      employerRate: rate.employerRate,
      wageCeiling: rate.wageCeiling,
      slabCount: (rate.slabs ?? []).length,
    },
  });

  return ok(rate, 201);
}, { actorTypes: ['TENANT_USER'] });
