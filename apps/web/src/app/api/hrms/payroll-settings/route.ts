import type { NextRequest } from 'next/server';
import { PERMISSIONS, updatePayrollSettingsSchema } from '@pon/shared';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { db, payrollSettings } from '@/server/db';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * How this tenant runs payroll (§35).
 *
 * The loss-of-pay basis is the significant one: it decides what a day of salary
 * is worth, and there is no defensible default, which is why it is configured
 * rather than assumed. A payroll run copies the basis it used onto itself, so
 * changing this later cannot restate a run already approved.
 */
export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.PAYROLL_VIEW);
  const tenantId = RequestContext.requireTenantId();

  const [row] = await db.select().from(payrollSettings).where(eq(payrollSettings.tenantId, tenantId)).limit(1);
  // Reported as unconfigured rather than invented, so the UI can say so.
  return ok(row ?? { tenantId, configured: false, lopBasis: 'CALENDAR_DAYS', payrollDay: 1, netRounding: '1' });
}, { actorTypes: ['TENANT_USER'] });

const patchSchema = updatePayrollSettingsSchema.extend({
  permissionMaxMinutesPerRequest: z.number().int().min(0).max(1440).optional(),
  permissionMaxPerMonth: z.number().int().min(0).max(100).optional(),
  permissionMaxMinutesPerMonth: z.number().int().min(0).max(10_000).optional(),
});

export const PATCH = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PAYROLL_PROCESS);
  const tenantId = RequestContext.requireTenantId();
  const body = patchSchema.parse(await req.json());

  const values = {
    ...body,
    netRounding: body.netRounding === undefined ? undefined : String(body.netRounding),
    updatedBy: RequestContext.current().userId,
    updatedAt: new Date(),
  };

  const [existing] = await db.select({ id: payrollSettings.id }).from(payrollSettings).where(eq(payrollSettings.tenantId, tenantId)).limit(1);

  const [row] = existing
    ? await db.update(payrollSettings).set(values).where(eq(payrollSettings.id, existing.id)).returning()
    : await db
        .insert(payrollSettings)
        .values({ ...values, tenantId, createdBy: RequestContext.current().userId })
        .returning();

  await audit({ action: 'PAYROLL_SETTINGS_UPDATE', entity: 'PAYROLL_SETTINGS', entityId: row!.id, newValue: row });
  return ok(row!);
}, { actorTypes: ['TENANT_USER'] });
