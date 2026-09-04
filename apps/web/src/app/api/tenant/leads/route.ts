import type { NextRequest } from 'next/server';
import { createLeadSchema, leadListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createLead, listLeads } from '@/server/services/lead.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = leadListQuerySchema.parse(Object.fromEntries(searchParams));
  const result = await listLeads(tenantId, query);
  return ok(result);
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAD_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const store = RequestContext.current();
  const body = createLeadSchema.parse(await req.json());

  const lead = await createLead(tenantId, body, store.userId);
  await audit({ action: 'LEAD_CREATE', entity: 'LEAD', entityId: lead.id, newValue: lead });

  return ok(lead, 201);
}, { actorTypes: ['TENANT_USER'] });
