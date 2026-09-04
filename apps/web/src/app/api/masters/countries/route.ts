import type { NextRequest } from 'next/server';
import { countryListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { listCountries } from '@/server/services/geo.service';
import { ok } from '@/lib/http';

/** Global reference data, no tenant scoping and no dedicated permission — any authenticated tenant user can read it. */
export const GET = withAuth(async (req: NextRequest) => {
  const { searchParams } = new URL(req.url);
  const query = countryListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listCountries(query));
}, { actorTypes: ['TENANT_USER'] });
