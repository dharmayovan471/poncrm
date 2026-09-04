import { updateSupplierSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteSupplier, getSupplierById, updateSupplier } from '@/server/services/supplier.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SUPPLIER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getSupplierById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SUPPLIER_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateSupplierSchema.parse(await req.json());

  const { before, after } = await updateSupplier(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SUPPLIER_UPDATE', entity: 'SUPPLIER', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SUPPLIER_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteSupplier(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'SUPPLIER_DELETE', entity: 'SUPPLIER', entityId: id, oldValue: deleted });

  return ok({ message: `Supplier ${deleted.supplierCode} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
