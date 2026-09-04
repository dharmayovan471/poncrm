import type { NextRequest } from 'next/server';
import { consentListQuerySchema, PERMISSIONS, recordConsentSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listConsent, recordConsent } from '@/server/services/consent.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CONSENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = consentListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listConsent(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

/** Appends a decision. Nothing here ever updates or removes an earlier one. */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CONSENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = recordConsentSchema.parse(await req.json());

  const row = await recordConsent(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'CONSENT_RECORD', entity: 'CONSENT', entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
