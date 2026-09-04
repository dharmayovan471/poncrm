import { getRecentLoginActivity } from '@/server/services/dashboard.service';
import { withAuth } from '@/server/middleware/with-auth';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  const activity = await getRecentLoginActivity();
  return ok(activity);
}, { actorTypes: ['SUPER_ADMIN'] });
