import type { NextRequest } from 'next/server';
import { PERMISSIONS, pipelineQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getPipelineBoard } from '@/server/services/opportunity.service';
import { ok } from '@/lib/http';

/** Every stage with its deals and column totals — the Kanban board. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = pipelineQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await getPipelineBoard(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
