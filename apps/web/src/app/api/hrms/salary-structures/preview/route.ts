import type { NextRequest } from 'next/server';
import { PERMISSIONS, previewSalaryStructureSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { resolveStructureItems } from '@/server/services/salary-structure.service';
import { ok } from '@/lib/http';

/**
 * Resolves percentage components and totals without saving, so the form shows
 * the same gross, net and CTC the server would store (spec §24 — calculations
 * are server-side, including the preview).
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SALARY_STRUCTURE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = previewSalaryStructureSchema.parse(await req.json());

  return ok(await resolveStructureItems(tenantId, body.items));
}, { actorTypes: ['TENANT_USER'] });
