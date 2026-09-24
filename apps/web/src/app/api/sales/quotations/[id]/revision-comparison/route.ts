import type { NextRequest } from 'next/server';
import { compareQuotationRevisionsQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { compareQuotationRevisions } from '@/server/services/quotation-revision.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (req: NextRequest, ctx) => {
  requirePermission(PERMISSIONS.SQ_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const { searchParams } = new URL(req.url);
  const query = compareQuotationRevisionsQuerySchema.parse(Object.fromEntries(searchParams));

  return ok(await compareQuotationRevisions(tenantId, id, query.from, query.to));
}, { actorTypes: ['TENANT_USER'] });
