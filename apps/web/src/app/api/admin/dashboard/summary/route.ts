import { getDashboardSummary } from '@/server/services/dashboard.service';
import { withAuth } from '@/server/middleware/with-auth';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  const summary = await getDashboardSummary();
  return ok(summary);
}, { actorTypes: ['SUPER_ADMIN'] });
