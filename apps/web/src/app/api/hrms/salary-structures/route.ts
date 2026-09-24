import type { NextRequest } from 'next/server';
import { createSalaryStructureSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createStructure } from '@/server/services/salary-structure.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Creates or revises an employee's salary structure (spec §21–22).
 *
 * There is no PATCH: a structure is never edited once active. A change of pay
 * POSTs a new structure, which supersedes the one before it.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SALARY_STRUCTURE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createSalaryStructureSchema.parse(await req.json());

  const structure = await createStructure(tenantId, body, RequestContext.current().userId);

  // Pay changes are on §59's list of sensitive events, so this is always audited.
  await audit({
    action: 'SALARY_STRUCTURE_CREATE',
    entity: 'SALARY_STRUCTURE',
    entityId: structure.id,
    newValue: {
      employeeId: structure.employeeId,
      effectiveFrom: structure.effectiveFrom,
      ctc: structure.ctc,
      netSalary: structure.netSalary,
      revisionReason: structure.revisionReason,
      revisionNumber: structure.revisionNumber,
    },
  });

  return ok(structure, 201);
}, { actorTypes: ['TENANT_USER'] });
