import { z } from 'zod';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { convertProposalToQuotation } from '@/server/services/proposal.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

const convertSchema = z.object({
  quotationDate: z.string().min(1, 'Quotation date is required').default(new Date().toISOString().slice(0, 10)),
});

/**
 * Proposal → Quotation. Requires both permissions, because it genuinely
 * performs both acts: it closes the proposal and raises a priced quotation.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PROPOSAL_EDIT);
  requirePermission(PERMISSIONS.SQ_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = convertSchema.parse(await req.json().catch(() => ({})));

  const result = await convertProposalToQuotation(tenantId, id, body.quotationDate, RequestContext.current().userId);
  await audit({
    action: 'PROPOSAL_CONVERT',
    entity: 'PROPOSAL',
    entityId: id,
    newValue: { quotationId: result.quotation.id, quotationNumber: result.quotation.quotationNumber, linesQuoted: result.linesQuoted },
  });

  return ok(result, 201);
}, { actorTypes: ['TENANT_USER'] });
