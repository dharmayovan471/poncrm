import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { listAllowedSuggestions } from '@/server/services/assistant/assistant.service';
import { ok } from '@/lib/http';

/** What this particular user is allowed to ask — drives the starter chips in the chat panel. */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.ASSISTANT_USE);
  return ok(listAllowedSuggestions());
}, { actorTypes: ['TENANT_USER'] });
