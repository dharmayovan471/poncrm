import { and, eq, isNull } from 'drizzle-orm';
import { db, employeeBankAccounts, employeeDocuments, employeeHistory, employees } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { assertEmployeeInScope } from './hr-scope.service';

/**
 * Onboarding completion, computed live from real rows — same philosophy as
 * Setup Master's completion percentage, not a stored per-step flag that can
 * drift from reality. §13's example: "Personal ✓ / Employment ✓ / Bank ✓ /
 * Documents ✓ / Salary ○".
 */
export interface OnboardingStep {
  key: 'personal' | 'employment' | 'bank' | 'documents' | 'salary';
  label: string;
  complete: boolean;
}

export async function getOnboardingProgress(tenantId: string, employeeId: string) {
  await assertEmployeeInScope(employeeId);
  const employee = await db.query.employees.findFirst({
    where: and(eq(employees.id, employeeId), eq(employees.tenantId, tenantId), isNull(employees.deletedAt)),
  });
  if (!employee) throw new NotFoundError('Employee');

  const [bankAccount] = await db
    .select({ id: employeeBankAccounts.id })
    .from(employeeBankAccounts)
    .where(and(eq(employeeBankAccounts.tenantId, tenantId), eq(employeeBankAccounts.employeeId, employeeId), isNull(employeeBankAccounts.deletedAt)))
    .limit(1);
  const [document] = await db
    .select({ id: employeeDocuments.id })
    .from(employeeDocuments)
    .where(and(eq(employeeDocuments.tenantId, tenantId), eq(employeeDocuments.employeeId, employeeId), isNull(employeeDocuments.deletedAt)))
    .limit(1);

  const steps: OnboardingStep[] = [
    { key: 'personal', label: 'Personal', complete: Boolean(employee.firstName && employee.mobile) },
    {
      key: 'employment',
      label: 'Employment',
      complete: Boolean(employee.departmentId && employee.designationId && employee.employmentStatusId),
    },
    { key: 'bank', label: 'Bank', complete: Boolean(bankAccount) },
    { key: 'documents', label: 'Documents', complete: Boolean(document) },
    // Salary Structure assignment lands in Phase 3 — always shown as pending until that exists.
    { key: 'salary', label: 'Salary', complete: false },
  ];

  const completedCount = steps.filter((s) => s.complete).length;
  const percent = Math.round((completedCount / steps.length) * 100);

  return { steps, percent, onboardingStatus: employee.onboardingStatus };
}

export async function activateEmployee(tenantId: string, employeeId: string, activatedBy: string) {
  await assertEmployeeInScope(employeeId);
  const employee = await db.query.employees.findFirst({
    where: and(eq(employees.id, employeeId), eq(employees.tenantId, tenantId), isNull(employees.deletedAt)),
  });
  if (!employee) throw new NotFoundError('Employee');
  if (employee.onboardingStatus === 'ACTIVE') throw new ConflictError('This employee is already active');

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(employees)
      .set({ onboardingStatus: 'ACTIVE', updatedBy: activatedBy, updatedAt: new Date() })
      .where(and(eq(employees.id, employeeId), eq(employees.tenantId, tenantId)))
      .returning();

    await tx.insert(employeeHistory).values({
      tenantId,
      employeeId,
      eventType: 'ONBOARDING_STEP_COMPLETED',
      description: 'Onboarding completed — employee activated',
      recordedBy: activatedBy,
    });

    return updated!;
  });
}
