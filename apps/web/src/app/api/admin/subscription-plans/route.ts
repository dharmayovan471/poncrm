import { listSubscriptionPlans } from '@/server/services/tenant.service';
import { withAuth } from '@/server/middleware/with-auth';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  const plans = await listSubscriptionPlans();
  return ok(plans);
}, { actorTypes: ['SUPER_ADMIN'] });
