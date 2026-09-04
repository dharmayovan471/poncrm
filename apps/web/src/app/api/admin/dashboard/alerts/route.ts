import { getSystemAlerts } from '@/server/services/dashboard.service';
import { withAuth } from '@/server/middleware/with-auth';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  const alerts = await getSystemAlerts();
  return ok(alerts);
}, { actorTypes: ['SUPER_ADMIN'] });
