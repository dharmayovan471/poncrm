import type { NextRequest } from 'next/server';
import { contactListQuerySchema, createContactSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createContact, listContacts } from '@/server/services/customer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CONTACT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = contactListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listContacts(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CONTACT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createContactSchema.parse(await req.json());

  const contact = await createContact(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'CONTACT_CREATE', entity: 'CONTACT', entityId: contact.id, newValue: contact });

  return ok(contact, 201);
}, { actorTypes: ['TENANT_USER'] });
