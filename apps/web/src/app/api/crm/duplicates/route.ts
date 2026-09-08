import { z } from 'zod';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { findDuplicates } from '@/server/services/duplicate-detection.service';
import { ok } from '@/lib/http';

const querySchema = z.object({
  entityType: z.enum(['LEAD', 'CUSTOMER']).default('LEAD'),
});

/**
 * Lists likely duplicate leads or customers.
 *
 * Read-only by design — it never merges anything. Permission is checked against
 * the entity actually being scanned, so someone who cannot see customers cannot
 * enumerate them through this route either.
 */
export const GET = withAuth(async (req) => {
  const tenantId = RequestContext.requireTenantId();
  const { entityType } = querySchema.parse(Object.fromEntries(new URL(req.url).searchParams));

  requirePermission(entityType === 'LEAD' ? PERMISSIONS.LEAD_VIEW : PERMISSIONS.CUSTOMER_VIEW);

  return ok(await findDuplicates(tenantId, entityType));
}, { actorTypes: ['TENANT_USER'] });
