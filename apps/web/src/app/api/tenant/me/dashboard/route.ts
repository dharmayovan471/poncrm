import { eq } from 'drizzle-orm';
import { db, tenants, users } from '@/server/db';
import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { ok, NotFoundError } from '@/lib/http';

/** Phase-1 proof that an authenticated tenant user can reach a tenant-scoped endpoint. */
export const GET = withAuth(async () => {
  const store = RequestContext.current();
  const user = await db.query.users.findFirst({ where: eq(users.id, store.userId) });
  if (!user || !store.tenantId) throw new NotFoundError('Account');
  const tenant = await db.query.tenants.findFirst({ where: eq(tenants.id, store.tenantId) });
  if (!tenant) throw new NotFoundError('Tenant');

  return ok({
    greeting: `Welcome, ${user.firstName} ${user.lastName}`,
    tenant: { companyName: tenant.companyName, tenantCode: tenant.tenantCode, status: tenant.status },
  });
}, { actorTypes: ['TENANT_USER'] });
