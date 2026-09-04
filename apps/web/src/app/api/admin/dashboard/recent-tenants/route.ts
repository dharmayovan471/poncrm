import { getRecentTenants } from '@/server/services/dashboard.service';
import { withAuth } from '@/server/middleware/with-auth';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  const tenants = await getRecentTenants();
  return ok(tenants);
}, { actorTypes: ['SUPER_ADMIN'] });
