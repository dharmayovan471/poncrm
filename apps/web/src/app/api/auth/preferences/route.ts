import type { NextRequest } from 'next/server';
import { updatePreferencesSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { updatePreferences } from '@/server/services/preferences.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth(async (req: NextRequest) => {
  const store = RequestContext.current();
  const body = updatePreferencesSchema.parse(await req.json());

  const preferences = await updatePreferences(store.actorType, store.userId, body);
  return ok(preferences);
});
