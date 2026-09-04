import { createBankDetailSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission, hasPermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createBankDetail, listBankDetails, maskAccountNumber } from '@/server/services/customer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** A viewer with CUSTOMER_BANK_VIEW but not the MANAGE right sees every account number masked to its last 4 digits. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_BANK_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const rows = await listBankDetails(tenantId, id);
  const canSeeFull = hasPermission(PERMISSIONS.CUSTOMER_BANK_MANAGE);
  const data = canSeeFull ? rows : rows.map((r) => ({ ...r, accountNumber: maskAccountNumber(r.accountNumber) }));

  return ok(data);
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_BANK_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createBankDetailSchema.parse({ ...(await req.json()), customerId: id });

  const row = await createBankDetail(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_BANK_CREATE', entity: 'CUSTOMER_BANK', entityId: row.id, newValue: { ...row, accountNumber: maskAccountNumber(row.accountNumber) } });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
