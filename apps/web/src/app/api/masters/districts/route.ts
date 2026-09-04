import type { NextRequest } from 'next/server';
import { createDistrictSchema, districtListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { createDistrict, listDistricts } from '@/server/services/geo.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Global reference data, no tenant scoping and no dedicated permission — any authenticated tenant user can read it. */
export const GET = withAuth(async (req: NextRequest) => {
  const { searchParams } = new URL(req.url);
  const query = districtListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listDistricts(query));
}, { actorTypes: ['TENANT_USER'] });

/** Districts start unseeded — an admin creates the ones their tenant operates in, reusing the CRM-master permission. */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CRM_MASTER_MANAGE);
  const body = createDistrictSchema.parse(await req.json());

  const district = await createDistrict(body);
  await audit({ action: 'DISTRICT_CREATE', entity: 'DISTRICT', entityId: district.id, newValue: district });

  return ok(district, 201);
}, { actorTypes: ['TENANT_USER'] });
