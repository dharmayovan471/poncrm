import { PERMISSIONS, updateDistrictSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { updateDistrict } from '@/server/services/geo.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CRM_MASTER_MANAGE);
  const { id } = await ctx.params;
  const body = updateDistrictSchema.parse(await req.json());

  const district = await updateDistrict(id, body);
  await audit({ action: 'DISTRICT_UPDATE', entity: 'DISTRICT', entityId: id, newValue: district });

  return ok(district);
}, { actorTypes: ['TENANT_USER'] });
