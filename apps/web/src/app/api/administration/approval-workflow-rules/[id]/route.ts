import { updateApprovalWorkflowRuleSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteApprovalWorkflowRule, getApprovalWorkflowRuleById, updateApprovalWorkflowRule } from '@/server/services/setup-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.APPROVAL_WORKFLOW_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getApprovalWorkflowRuleById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.APPROVAL_WORKFLOW_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateApprovalWorkflowRuleSchema.parse(await req.json());

  const { before, after } = await updateApprovalWorkflowRule(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'APPROVAL_WORKFLOW_RULE_UPDATE', entity: 'APPROVAL_WORKFLOW_RULE', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.APPROVAL_WORKFLOW_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteApprovalWorkflowRule(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'APPROVAL_WORKFLOW_RULE_DELETE', entity: 'APPROVAL_WORKFLOW_RULE', entityId: id, oldValue: deleted });

  return ok({ message: `Rule deleted.` });
}, { actorTypes: ['TENANT_USER'] });
