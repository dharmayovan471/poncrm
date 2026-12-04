import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';

export const ACCOUNTS_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_VIEW },
    loadComponent: () => import('./accounts-home.component').then((m) => m.AccountsHomeComponent),
  },
  {
    path: 'expenses',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_VIEW },
    loadComponent: () => import('./expenses/expense-list.component').then((m) => m.ExpenseListComponent),
  },
  {
    path: 'expenses/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.EXPENSE_CREATE },
    loadComponent: () => import('./expenses/expense-form.component').then((m) => m.ExpenseFormComponent),
  },
  {
    path: 'ledgers',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_VIEW },
    loadComponent: () => import('./ledgers/ledger-list.component').then((m) => m.LedgerListComponent),
  },
  {
    path: 'groups',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_VIEW },
    loadComponent: () => import('./ledgers/group-list.component').then((m) => m.GroupListComponent),
  },
  {
    path: 'opening-balances',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_VIEW },
    loadComponent: () => import('./setup/opening-balances.component').then((m) => m.OpeningBalancesComponent),
  },
  {
    path: 'settings',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_VIEW },
    loadComponent: () => import('./setup/accounts-settings.component').then((m) => m.AccountsSettingsComponent),
  },
  {
    path: 'unposted',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_VIEW },
    loadComponent: () => import('./setup/unposted.component').then((m) => m.UnpostedComponent),
  },
  {
    path: 'day-book',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/day-book.component').then((m) => m.DayBookComponent),
  },
  {
    path: 'reports/ledger',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/ledger-statement.component').then((m) => m.LedgerStatementComponent),
  },
  {
    path: 'reports/cash-bank',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW, cashBank: true },
    loadComponent: () => import('./reports/ledger-statement.component').then((m) => m.LedgerStatementComponent),
  },
  {
    path: 'reports/trial-balance',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/trial-balance.component').then((m) => m.TrialBalanceComponent),
  },
  {
    path: 'reports/profit-loss',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/profit-loss.component').then((m) => m.ProfitLossComponent),
  },
  {
    path: 'vouchers/:id/print',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_VIEW },
    loadComponent: () => import('./vouchers/voucher-print.component').then((m) => m.VoucherPrintComponent),
  },
  {
    path: 'vouchers/new/:type',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.VOUCHER_CREATE },
    loadComponent: () => import('./vouchers/voucher-form.component').then((m) => m.VoucherFormComponent),
  },
  {
    path: 'reports/balance-sheet',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/balance-sheet.component').then((m) => m.BalanceSheetComponent),
  },
  {
    path: 'reports/outstanding',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/outstanding.component').then((m) => m.OutstandingComponent),
  },
  {
    path: 'reports/gst',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/gst-summary.component').then((m) => m.GstSummaryComponent),
  },
  {
    path: 'reports/tds',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/tds-report.component').then((m) => m.TdsReportComponent),
  },
  {
    path: 'bank-reco',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
    loadComponent: () => import('./reports/bank-reco.component').then((m) => m.BankRecoComponent),
  },
];
