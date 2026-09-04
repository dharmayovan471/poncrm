import { convertLeadToCustomerSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { convertLeadToCustomer } from '@/server/services/customer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Promotes a won lead to a customer account. Needs the right to create a
 * customer, not merely to convert a lead — it creates a new commercial record.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = convertLeadToCustomerSchema.parse(await req.json());

  const { customer, contact } = await convertLeadToCustomer(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'LEAD_CONVERT_TO_CUSTOMER',
    entity: 'CUSTOMER',
    entityId: customer.id,
    newValue: { customer, contact, leadId: id },
  });

  return ok({ customer, contact }, 201);
}, { actorTypes: ['TENANT_USER'] });
