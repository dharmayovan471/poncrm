import { createLeadNoteSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createLeadNote, listLeadNotes } from '@/server/services/lead-note.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const notes = await listLeadNotes(tenantId, id);
  return ok(notes);
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_NOTE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createLeadNoteSchema.parse(await req.json());

  const note = await createLeadNote(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'LEAD_NOTE_CREATE', entity: 'LEAD', entityId: id, newValue: note });

  return ok(note, 201);
}, { actorTypes: ['TENANT_USER'] });
