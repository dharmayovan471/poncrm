import type { NextRequest } from 'next/server';
import { CONSENT_CHANNELS, PERMISSIONS, type ConsentChannel } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listOptedOutSubjects } from '@/server/services/consent.service';
import { ok } from '@/lib/http';

/** The suppression register: everyone currently opted out, by channel. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CONSENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const raw = new URL(req.url).searchParams.get('channel');
  const channel = CONSENT_CHANNELS.includes(raw as ConsentChannel) ? (raw as ConsentChannel) : undefined;
  return ok(await listOptedOutSubjects(tenantId, channel));
}, { actorTypes: ['TENANT_USER'] });
