import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, Router } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type {
  Employee,
  EmployeeBankAccount,
  EmployeeDocument,
  EmployeeEmergencyContact,
  EmployeeHistoryEntry,
  OnboardingProgress,
} from '../models/employee.models';
import { EmployeeService } from '../services/employee.service';
import { EmployeeFormComponent } from './employee-form.component';
import { SalaryTabComponent } from '../salary/salary-tab.component';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-employee-detail',
  imports: [DatePipe,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    BreadcrumbComponent,
    EmployeeFormComponent,
    SalaryTabComponent, AutoCapitalizeDirective],
  templateUrl: './employee-detail.component.html',
})
export class EmployeeDetailComponent {
  private readonly employeeService = inject(EmployeeService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly permissions = inject(PermissionService);

  protected readonly id = this.route.snapshot.paramMap.get('id') ?? '';

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly employee = signal<Employee | null>(null);
  protected readonly selectedTabIndex = signal(0);

  /** Seeing an employee's record is not the same as seeing what they are paid. */
  protected readonly canViewSalary = computed(() => this.permissions.has(PERMISSIONS.SALARY_VIEW));

  protected readonly employeeName = computed(() => {
    const e = this.employee();
    return e ? [e.firstName, e.lastName].filter(Boolean).join(' ') : '';
  });

  protected readonly onboarding = signal<OnboardingProgress | null>(null);

  protected readonly bankAccounts = signal<EmployeeBankAccount[]>([]);
  protected readonly bankLoaded = signal(false);
  protected readonly addingBank = signal(false);
  protected bankName = '';
  protected bankAccountHolderName = '';
  protected bankAccountNumber = '';
  protected bankIfsc = '';
  protected bankBranch = '';

  protected readonly documents = signal<EmployeeDocument[]>([]);
  protected readonly documentsLoaded = signal(false);
  protected uploadExpiryDate = '';
  protected uploadIssueDate = '';

  protected readonly emergencyContacts = signal<EmployeeEmergencyContact[]>([]);
  protected readonly contactsLoaded = signal(false);
  protected readonly addingContact = signal(false);
  protected contactName = '';
  protected contactRelationship = '';
  protected contactPhone = '';

  protected readonly history = signal<EmployeeHistoryEntry[]>([]);
  protected readonly historyLoaded = signal(false);

  constructor() {
    this.load();
  }

  protected initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase();
  }

  protected fullName(e: Employee): string {
    return e.displayName ?? [e.firstName, e.lastName].filter(Boolean).join(' ');
  }

  private load(): void {
    this.state.set('loading');
    this.employeeService.get(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.employee.set(res.data);
          this.state.set('ready');
          this.loadOnboarding();
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  private loadOnboarding(): void {
    this.employeeService.onboarding(this.id).subscribe({
      next: (res) => { if (res.success) this.onboarding.set(res.data); },
      error: () => undefined,
    });
  }

  /**
   * Keyed on the tab's label rather than its index: the Salary tab only renders
   * for users who may see pay, so the indices shift from one user to the next.
   */
  protected onTabChange(label: string): void {
    if (label === 'Bank' && !this.bankLoaded()) this.loadBankAccounts();
    if (label === 'Documents' && !this.documentsLoaded()) this.loadDocuments();
    if (label === 'Emergency Contacts' && !this.contactsLoaded()) this.loadEmergencyContacts();
    if (label === 'Timeline' && !this.historyLoaded()) this.loadHistory();
  }

  protected onEmployeeSaved(employee: Employee): void {
    this.employee.set(employee);
    this.loadOnboarding();
  }

  protected activate(): void {
    confirmDialog(this.dialog, {
      title: 'Activate employee',
      message: 'Mark onboarding complete and activate this employee?',
      confirmLabel: 'Activate',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.employeeService.activate(this.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Employee activated.');
            this.employee.set(res.data);
            this.loadOnboarding();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Bank accounts ---------------- */

  private loadBankAccounts(): void {
    this.employeeService.bankAccounts(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.bankAccounts.set(res.data);
          this.bankLoaded.set(true);
        }
      },
      error: () => undefined,
    });
  }

  protected startAddBank(): void {
    this.addingBank.set(true);
    this.bankName = '';
    this.bankAccountHolderName = '';
    this.bankAccountNumber = '';
    this.bankIfsc = '';
    this.bankBranch = '';
  }

  protected revealBankAccount(account: EmployeeBankAccount): void {
    this.employeeService.bankAccounts(this.id, true).subscribe({
      next: (res) => {
        if (res.success) {
          const revealed = res.data.find((a) => a.id === account.id);
          if (revealed) this.bankAccounts.update((list) => list.map((a) => (a.id === account.id ? revealed : a)));
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected saveBankAccount(): void {
    if (!this.bankAccountNumber.trim()) {
      this.toast.error('Account number is required.');
      return;
    }
    this.busy.set(true);
    this.employeeService
      .addBankAccount(this.id, {
        bankName: this.bankName.trim() || undefined,
        accountHolderName: this.bankAccountHolderName.trim() || undefined,
        accountNumber: this.bankAccountNumber.trim(),
        ifsc: this.bankIfsc.trim() || undefined,
        branch: this.bankBranch.trim() || undefined,
        isPrimary: this.bankAccounts().length === 0,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success('Bank account added.');
            this.addingBank.set(false);
            this.loadBankAccounts();
            this.loadOnboarding();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected removeBankAccount(account: EmployeeBankAccount): void {
    confirmDialog(this.dialog, { title: 'Remove bank account', message: 'Remove this bank account?', confirmLabel: 'Remove', danger: true }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.employeeService.deleteBankAccount(this.id, account.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Bank account removed.'); this.loadBankAccounts(); this.loadOnboarding(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Documents ---------------- */

  private loadDocuments(): void {
    this.employeeService.documents(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.documents.set(res.data);
          this.documentsLoaded.set(true);
        }
      },
      error: () => undefined,
    });
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.busy.set(true);
    this.employeeService
      .uploadDocument(this.id, file, { issueDate: this.uploadIssueDate || undefined, expiryDate: this.uploadExpiryDate || undefined })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          input.value = '';
          if (res.success) {
            this.toast.success(`${res.data.fileName} uploaded.`);
            this.uploadIssueDate = '';
            this.uploadExpiryDate = '';
            this.loadDocuments();
            this.loadOnboarding();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          input.value = '';
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected documentUrl(doc: EmployeeDocument): string {
    return this.employeeService.documentDownloadUrl(this.id, doc.id);
  }

  protected documentStatusClass(status: string | null): string {
    return {
      VALID: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
      EXPIRING_SOON: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
      EXPIRED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
    }[status ?? ''] ?? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300';
  }

  protected verificationStatusClass(status: string): string {
    return {
      VERIFIED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
      REJECTED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
      PENDING: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    }[status] ?? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300';
  }

  protected verifyDocument(doc: EmployeeDocument, verificationStatus: 'VERIFIED' | 'REJECTED'): void {
    this.employeeService.verifyDocument(this.id, doc.id, verificationStatus).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success(verificationStatus === 'VERIFIED' ? 'Document verified.' : 'Document rejected.');
          this.loadDocuments();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeDocument(doc: EmployeeDocument): void {
    confirmDialog(this.dialog, { title: 'Delete document', message: `Delete "${doc.fileName}"?`, confirmLabel: 'Delete', danger: true }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.employeeService.deleteDocument(this.id, doc.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Document removed.'); this.loadDocuments(); this.loadOnboarding(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Emergency contacts ---------------- */

  private loadEmergencyContacts(): void {
    this.employeeService.emergencyContacts(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.emergencyContacts.set(res.data);
          this.contactsLoaded.set(true);
        }
      },
      error: () => undefined,
    });
  }

  protected startAddContact(): void {
    this.addingContact.set(true);
    this.contactName = '';
    this.contactRelationship = '';
    this.contactPhone = '';
  }

  protected saveEmergencyContact(): void {
    if (!this.contactName.trim()) {
      this.toast.error('A contact needs a name.');
      return;
    }
    this.busy.set(true);
    this.employeeService
      .addEmergencyContact(this.id, {
        name: this.contactName.trim(),
        relationship: this.contactRelationship.trim() || undefined,
        phone: this.contactPhone.trim() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success(`${res.data.name} added.`);
            this.addingContact.set(false);
            this.loadEmergencyContacts();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected removeEmergencyContact(contact: EmployeeEmergencyContact): void {
    confirmDialog(this.dialog, { title: 'Delete contact', message: `Delete ${contact.name}?`, confirmLabel: 'Delete', danger: true }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.employeeService.deleteEmergencyContact(this.id, contact.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Contact removed.'); this.loadEmergencyContacts(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- History ---------------- */

  private loadHistory(): void {
    this.employeeService.history(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.history.set(res.data);
          this.historyLoaded.set(true);
        }
      },
      error: () => undefined,
    });
  }

  protected back(): void {
    void this.router.navigate(['/hrms/employees']);
  }

  protected removeEmployee(): void {
    const current = this.employee();
    if (!current) return;
    confirmDialog(this.dialog, {
      title: 'Delete employee',
      message: `Delete ${this.fullName(current)} (${current.employeeCode})? This can be undone by an administrator.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.employeeService.delete(this.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Employee deleted.'); this.back(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
