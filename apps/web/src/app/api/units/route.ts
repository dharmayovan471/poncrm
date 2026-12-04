import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { unitsMap } from '@/server/services/units.service';
import { ok } from '@/lib/http';

/** Unit codes for every product (stock, purchase and sales unit), for showing units beside quantities. */
export const GET = withAuth(async () => {
  const tenantId = RequestContext.requireTenantId();
  return ok(await unitsMap(tenantId));
}, { actorTypes: ['TENANT_USER'] });
