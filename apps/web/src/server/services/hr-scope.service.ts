import { and, eq, isNull } from 'drizzle-orm';
import { PERMISSIONS } from '@pon/shared';
import { db, employees } from '../db';
import { ForbiddenError } from '@/lib/http';
import { hasPermission } from '../middleware/require-permission';
import { RequestContext } from '../context/request-context';

/** EMPLOYEE_VIEW sees everyone; HR_SELF_SERVICE-only reaches the same route but is narrowed to their own record by getEmployeeScope() below. */
export function requireEmployeeViewOrSelfService(): void {
  if (!hasPermission(PERMISSIONS.EMPLOYEE_VIEW) && !hasPermission(PERMISSIONS.HR_SELF_SERVICE)) {
    throw new ForbiddenError(PERMISSIONS.EMPLOYEE_VIEW);
  }
}

/**
 * Employee row-level scoping — the first "see only your own / your team's
 * records" pattern in this codebase (mirrors the shape of
 * warehouse-scope.service.ts's getWarehouseScope/assertWarehouseInScope, but
 * is necessarily async: warehouse scope is precomputed onto the request
 * context at login, while an employee<->user link has no equivalent
 * precomputed field yet).
 *
 * Phase 1 only distinguishes admin (EMPLOYEE_VIEW: sees everyone) from ESS
 * (HR_SELF_SERVICE only: sees exactly their own employee record, if one is
 * linked to their login). Manager "my direct reports" scoping is added in
 * Phase 2 once `reportingManagerId` chains are actually consumed anywhere.
 */
export async function getEmployeeScope(): Promise<{ unrestricted: boolean; employeeIds: string[] }> {
  if (hasPermission(PERMISSIONS.EMPLOYEE_VIEW)) return { unrestricted: true, employeeIds: [] };

  const store = RequestContext.current();
  const tenantId = store.tenantId;
  if (!tenantId) return { unrestricted: false, employeeIds: [] };

  const [self] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.tenantId, tenantId), eq(employees.userId, store.userId), isNull(employees.deletedAt)));

  return { unrestricted: false, employeeIds: self ? [self.id] : [] };
}

export async function assertEmployeeInScope(employeeId: string): Promise<void> {
  const scope = await getEmployeeScope();
  if (!scope.unrestricted && !scope.employeeIds.includes(employeeId)) {
    throw new ForbiddenError('EMPLOYEE_OUT_OF_SCOPE');
  }
}

/** The current user's own employee record, if any — the anchor for every Employee Self Service screen. */
export async function getSelfEmployeeId(): Promise<string | null> {
  const store = RequestContext.current();
  const tenantId = store.tenantId;
  if (!tenantId) return null;

  const [self] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.tenantId, tenantId), eq(employees.userId, store.userId), isNull(employees.deletedAt)));

  return self?.id ?? null;
}
