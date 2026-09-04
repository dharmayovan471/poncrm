import type { NextRequest } from 'next/server';
import { createApprovalWorkflowRuleSchema, PERMISSIONS, setupMasterListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createApprovalWorkflowRule, listApprovalWorkflowRules } from '@/server/services/setup-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.APPROVAL_WORKFLOW_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = setupMasterListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listApprovalWorkflowRules(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.APPROVAL_WORKFLOW_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createApprovalWorkflowRuleSchema.parse(await req.json());

  const row = await createApprovalWorkflowRule(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'APPROVAL_WORKFLOW_RULE_CREATE', entity: 'APPROVAL_WORKFLOW_RULE', entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
