import type { NextRequest } from 'next/server';
import { stateListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { listStates } from '@/server/services/geo.service';
import { ok } from '@/lib/http';

/** Global reference data, no tenant scoping and no dedicated permission — any authenticated tenant user can read it. */
export const GET = withAuth(async (req: NextRequest) => {
  const { searchParams } = new URL(req.url);
  const query = stateListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listStates(query));
}, { actorTypes: ['TENANT_USER'] });
