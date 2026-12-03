import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { ok } from '@/lib/http';
import { listPostingIssues } from '@/server/services/accounts/report.service';

export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  const includeResolved = new URL(req.url).searchParams.get('includeResolved') === 'true';
  return ok(await listPostingIssues(tenantId, includeResolved));
}, { actorTypes: ['TENANT_USER'] });
