import { createLeadNoteSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createOpportunityNote, listOpportunityNotes } from '@/server/services/lead-note.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** A deal's own note trail — the same table and shape the Lead's Notes tab uses. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listOpportunityNotes(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createLeadNoteSchema.parse(await req.json());

  const note = await createOpportunityNote(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'OPPORTUNITY_NOTE_CREATE', entity: 'OPPORTUNITY', entityId: id, newValue: note });

  return ok(note, 201);
}, { actorTypes: ['TENANT_USER'] });
