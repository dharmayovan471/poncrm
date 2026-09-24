import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { findOpportunityByNumber } from '@/server/services/opportunity.service';
import { ok } from '@/lib/http';

const querySchema = z.object({ value: z.string().trim().min(1).max(30), excludeId: z.string().uuid().optional() });

/**
 * Backs the Add/Edit form's live "Opportunity No. already exists" check
 * while the user types a manual number — read-only, so gated by VIEW rather
 * than CREATE/EDIT (the actual save is still enforced separately, atomically,
 * by the DB's own unique index; this is a convenience check only).
 */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const { value, excludeId } = querySchema.parse(Object.fromEntries(searchParams));

  const existing = await findOpportunityByNumber(tenantId, value, excludeId);
  return ok({ available: !existing });
}, { actorTypes: ['TENANT_USER'] });
