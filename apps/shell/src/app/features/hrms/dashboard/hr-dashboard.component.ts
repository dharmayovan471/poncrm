import { DatePipe } from '@angular/common';
import { WorkflowPanelComponent } from '../../../shared/components/workflow-panel/workflow-panel.component';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { Branch } from '../models/employee.models';
import { BranchService } from '../services/branch.service';
import type { MasterRow } from '../../settings/setup-master/models/setup-master.models';
import { MasterRegistryService } from '../../settings/setup-master/services/master-registry.service';
import type { FinancialYear } from '../../settings/models/financial-year.models';
import { FinancialYearService } from '../../settings/services/financial-year.service';

type LoadState = 'loading' | 'ready' | 'error';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export interface HrDashboard {
  headcount: {
    total: number; active: number; probation: number; notice: number;
    exited: number; inactive: number; unassigned: number;
  };
  movement: { joiners: number; exits: number; netGrowth: number };
  byDepartment: Array<{ departmentId: string | null; departmentName: string; employees: number; percent: number }>;
  workforceTrend: Array<{ month: string; joiners: number; exits: number }>;
  byGender: Array<{ gender: string; total: number; percent: number }>;
  byEmploymentType: Array<{ employmentTypeId: string | null; employmentTypeName: string; total: number; percent: number }>;
  byBranch: Array<{ branchId: string | null; branchName: string; employees: number; percent: number }>;
  departmentSalaryCost: Array<{ department: string; net: number }>;
  payrollCostTrend: Array<{ month: string; gross: number; net: number }>;
  attendanceTrend: Array<{ month: string; presentPercent: number }>;
  leaveTrend: Array<{ month: string; days: number }>;
  overtimeCost: Array<{ month: string; amount: number }>;
  lopCost: Array<{ month: string; amount: number }>;
  celebrations: {
    birthdays: Array<{ id: string; name: string; date: string | null }>;
    anniversaries: Array<{ id: string; name: string; date: string; years: number }>;
  };
  /** The roster and register for today. Zero rostered means no roster, not nobody in. */
  today: {
    date: string;
    rostered: number;
    expected: number;
    present: number;
    absent: number;
    onLeave: number;
    onDuty: number;
    halfDay: number;
    weeklyOff: number;
    holiday: number;
    notMarked: number;
    lateToday: number;
    lopToday: number;
    attendancePercent: number;
  };
  leave: {
    byType: Array<{ leaveTypeId: string; leaveTypeName: string; requests: number; days: number }>;
    approvedDays: number;
    pendingRequests: number;
    pendingDays: number;
  };
  pendingApprovals: {
    leave: number;
    onDuty: number;
    permission: number;
    overtime: number;
    exitsInClearance: number;
    total: number;
  };
  /** The most recent run, summed from the payslips it issued. Null before the first run. */
  payroll: {
    id: string;
    documentNumber: string;
    year: number;
    month: number;
    status: string;
    periodStart: string;
    periodEnd: string;
    employees: number;
    gross: number;
    deductions: number;
    net: number;
  } | null;
  /** Which downstream modules have recorded anything — measured, not declared. */
  availability: { attendance: boolean; leave: boolean; od: boolean; payroll: boolean };
  documentsExpiring: Array<{ id: string; employeeId: string; employeeCode: string; name: string; fileName: string; expiryDate: string }>;
  probationDue: Array<{ id: string; employeeCode: string; name: string; probationEnd: string }>;
  confirmationDue: Array<{ id: string; employeeCode: string; name: string; probationEnd: string }>;
  complianceAlerts: Array<{ statutoryType: string; message: string }>;
}

/**
 * HR Dashboard (spec §38–39).
 *
 * A section whose module has recorded nothing renders an explicit "not yet
 * tracked" panel rather than a zero — §77 rules out mock data, and a confident
 * `0 absent today` is worse than an honest blank. Today goes one further: the
 * roster can be empty on a day the module is otherwise in use, so a missing
 * roster says so rather than reporting 0% attendance.
 */
@Component({
  selector: 'app-hr-dashboard',
  imports: [WorkflowPanelComponent, DatePipe, FormsModule, RouterLink, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, MoneyPipe],
  templateUrl: './hr-dashboard.component.html',
})
export class HrDashboardComponent {
  /** Until the module has any activity the panel shows a getting-started guide instead of empty charts. */
  protected readonly hasActivity = signal(true);
  private readonly api = inject(ApiService);
  private readonly branchService = inject(BranchService);
  private readonly masterService = inject(MasterRegistryService);
  private readonly financialYearService = inject(FinancialYearService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);

  /* ------------------------------- Filters ------------------------------- */

  protected readonly financialYears = signal<FinancialYear[]>([]);
  protected readonly branches = signal<Branch[]>([]);
  protected readonly departments = signal<MasterRow[]>([]);
  protected readonly designations = signal<MasterRow[]>([]);
  protected readonly employeeTypes = signal<MasterRow[]>([]);

  protected readonly financialYearId = signal('');
  protected readonly month = signal('');
  protected readonly branchId = signal('');
  protected readonly departmentId = signal('');
  protected readonly designationId = signal('');
  protected readonly employeeTypeId = signal('');

  protected readonly months = MONTH_NAMES;

  private loadFilters(): void {
    const active = { pageSize: 100, isActive: true };
    this.financialYearService.list({ pageSize: 50 }).subscribe({
      next: (res) => { if (res.success) this.financialYears.set(res.data.items); },
      error: () => undefined,
    });
    this.branchService.list(active).subscribe({
      next: (res) => { if (res.success) this.branches.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('departments', active).subscribe({
      next: (res) => { if (res.success) this.departments.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('designations', active).subscribe({
      next: (res) => { if (res.success) this.designations.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('employee-types', active).subscribe({
      next: (res) => { if (res.success) this.employeeTypes.set(res.data.items); },
      error: () => undefined,
    });
  }

  /** The financial year the Month dropdown narrows within — a month is meaningless without one. */
  protected readonly selectedFinancialYear = computed(() => this.financialYears().find((fy) => fy.id === this.financialYearId()) ?? null);

  /**
   * dateFrom/dateTo the API actually filters on, derived from the FY + Month
   * pickers rather than sent as separate params — the dashboard's own range
   * concept is already just a date span, so a financial year is "its date
   * span" and a month narrows that span to one month inside it.
   */
  private currentDateRange(): { dateFrom?: string; dateTo?: string } {
    const fy = this.selectedFinancialYear();
    if (!fy) return {};
    if (!this.month()) return { dateFrom: fy.startDate, dateTo: fy.endDate };

    const monthIndex = Number(this.month()); // 1-12
    const fyStart = new Date(`${fy.startDate}T00:00:00Z`);
    // The financial year's month sequence starts at its own start month, not January.
    const year = fyStart.getUTCFullYear() + (monthIndex < fyStart.getUTCMonth() + 1 ? 1 : 0);
    const from = new Date(Date.UTC(year, monthIndex - 1, 1));
    const to = new Date(Date.UTC(year, monthIndex, 0));
    return { dateFrom: from.toISOString().slice(0, 10), dateTo: to.toISOString().slice(0, 10) };
  }

  protected onFilterChange(): void {
    this.load();
  }

  protected clearFilters(): void {
    this.financialYearId.set('');
    this.month.set('');
    this.branchId.set('');
    this.departmentId.set('');
    this.designationId.set('');
    this.employeeTypeId.set('');
    this.load();
  }

  protected readonly hasActiveFilters = computed(() =>
    !!(this.financialYearId() || this.branchId() || this.departmentId() || this.designationId() || this.employeeTypeId()),
  );
  protected readonly data = signal<HrDashboard | null>(null);

  /** Bars scale to the largest department, not to the total. */
  protected readonly departmentMax = computed(() =>
    Math.max(1, ...(this.data()?.byDepartment ?? []).map((d) => d.employees)),
  );

  protected readonly trendMax = computed(() =>
    Math.max(1, ...(this.data()?.workforceTrend ?? []).flatMap((t) => [t.joiners, t.exits])),
  );

  protected readonly genderMax = computed(() => Math.max(1, ...(this.data()?.byGender ?? []).map((g) => g.total)));
  protected readonly employmentTypeMax = computed(() => Math.max(1, ...(this.data()?.byEmploymentType ?? []).map((t) => t.total)));
  protected readonly branchMax = computed(() => Math.max(1, ...(this.data()?.byBranch ?? []).map((b) => b.employees)));
  protected readonly departmentCostMax = computed(() => Math.max(1, ...(this.data()?.departmentSalaryCost ?? []).map((d) => d.net)));
  protected readonly payrollTrendMax = computed(() => Math.max(1, ...(this.data()?.payrollCostTrend ?? []).flatMap((t) => [t.gross, t.net])));
  protected readonly leaveTrendMax = computed(() => Math.max(1, ...(this.data()?.leaveTrend ?? []).map((t) => t.days)));
  protected readonly overtimeCostMax = computed(() => Math.max(1, ...(this.data()?.overtimeCost ?? []).map((t) => t.amount)));
  protected readonly lopCostMax = computed(() => Math.max(1, ...(this.data()?.lopCost ?? []).map((t) => t.amount)));

  private static readonly GENDER_LABEL: Record<string, string> = {
    MALE: 'Male',
    FEMALE: 'Female',
    OTHER: 'Other',
    PREFER_NOT_TO_SAY: 'Prefer not to say',
    NOT_SPECIFIED: 'Not specified',
  };
  protected genderLabel(gender: string): string {
    return HrDashboardComponent.GENDER_LABEL[gender] ?? gender;
  }

  /** Which downstream modules are live, for the "not yet tracked" strip. */
  protected readonly moduleStatus = computed(() => {
    const a = this.data()?.availability;
    return [
      { label: 'Attendance', icon: 'schedule', ready: a?.attendance ?? false },
      { label: 'Leave', icon: 'event_busy', ready: a?.leave ?? false },
      { label: 'OD / On Duty', icon: 'directions_car', ready: a?.od ?? false },
      { label: 'Payroll', icon: 'payments', ready: a?.payroll ?? false },
    ];
  });

  /** The month name a payroll run belongs to, so the card does not read "2026-12". */
  protected readonly payrollPeriod = computed(() => {
    const p = this.data()?.payroll;
    if (!p) return '';
    return `${MONTH_NAMES[p.month - 1] ?? p.month} ${p.year}`;
  });

  /**
   * A roster with nobody on it is not a day nobody came in.
   *
   * Attendance can be "available" — rows exist for other months — while today
   * has no roster at all, and reporting 0% attendance for that would be a
   * measurement of something that was never measured.
   */
  protected readonly todayRostered = computed(() => (this.data()?.today.rostered ?? 0) > 0);

  /** Days taken per leave type; bars scale to the largest, not to the total. */
  protected readonly leaveMax = computed(() =>
    Math.max(1, ...(this.data()?.leave.byType ?? []).map((t) => t.days)),
  );

  /** Only the queues that actually have something in them. */
  protected readonly approvalQueues = computed(() => {
    const a = this.data()?.pendingApprovals;
    if (!a) return [];
    return [
      { label: 'Leave', icon: 'event_busy', count: a.leave, route: '/hrms/leave' },
      { label: 'On duty', icon: 'directions_car', count: a.onDuty, route: '/hrms/requests' },
      { label: 'Permission', icon: 'schedule', count: a.permission, route: '/hrms/requests' },
      { label: 'Overtime', icon: 'more_time', count: a.overtime, route: '/hrms/requests' },
      { label: 'Exit clearance', icon: 'logout', count: a.exitsInClearance, route: '/hrms/exits' },
    ].filter((q) => q.count > 0);
  });

  /** Employees with no employment status — a data-quality prompt, not a KPI. */
  protected readonly hasUnassigned = computed(() => (this.data()?.headcount.unassigned ?? 0) > 0);

  /**
   * The spec's 12-KPI strip, every card real data and every card a link to the
   * screen that explains it. Not full filtered drill-through (that needs each
   * target list — Employees/Attendance/Leave — to read a `?kpi=` param the way
   * the Lead List already does; none of them do yet, so this lands on the
   * right screen rather than a pre-filtered view of it).
   */
  protected readonly kpiCards = computed(() => {
    const d = this.data();
    if (!d) return [];
    return [
      { label: 'Total Employees', value: d.headcount.total, icon: 'groups', route: '/hrms/employees', queryParams: {} as Record<string, string>, isText: false },
      { label: 'Active Employees', value: d.headcount.active, icon: 'how_to_reg', route: '/hrms/employees', queryParams: { kpi: 'active' }, isText: false },
      { label: 'New Joiners', value: d.movement.joiners, icon: 'person_add', route: '/hrms/employees', queryParams: {}, isText: false },
      { label: 'Exits', value: d.movement.exits, icon: 'logout', route: '/hrms/exits', queryParams: {}, isText: false },
      { label: 'Present Today', value: d.today.present, icon: 'check_circle', route: '/hrms/attendance', queryParams: {}, isText: false },
      { label: 'Absent Today', value: d.today.absent, icon: 'cancel', route: '/hrms/attendance', queryParams: {}, isText: false },
      { label: 'On Leave', value: d.today.onLeave, icon: 'event_busy', route: '/hrms/leave', queryParams: {}, isText: false },
      { label: 'On Duty', value: d.today.onDuty, icon: 'directions_car', route: '/hrms/requests', queryParams: {}, isText: false },
      { label: 'Late Coming', value: d.today.lateToday, icon: 'schedule', route: '/hrms/attendance', queryParams: {}, isText: false },
      { label: 'LOP', value: d.today.lopToday, icon: 'money_off', route: '/hrms/attendance', queryParams: {}, isText: false },
      { label: 'Pending Approvals', value: d.pendingApprovals.total, icon: 'fact_check', route: '/hrms/approvals', queryParams: {}, isText: false },
      { label: 'Payroll Status', value: d.payroll?.status ?? 'No run yet', icon: 'payments', route: d.payroll ? `/hrms/payroll/${d.payroll.id}` : '/hrms/payroll', queryParams: {}, isText: true },
    ];
  });

  constructor() {
    this.loadFilters();
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    const { dateFrom, dateTo } = this.currentDateRange();
    const params: ApiQueryParams = {
      dateFrom,
      dateTo,
      branchId: this.branchId() || undefined,
      departmentId: this.departmentId() || undefined,
      designationId: this.designationId() || undefined,
      employeeTypeId: this.employeeTypeId() || undefined,
    };
    this.api.get<HrDashboard>('/hrms/dashboard', params).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.data.set(res.data);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected barWidth(value: number, max: number): string {
    return `${Math.max(2, Math.round((value / max) * 100))}%`;
  }
}
