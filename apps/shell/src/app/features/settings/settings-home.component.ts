import { Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { PERMISSIONS, type PermissionCode, type TenantModule } from '@pon/shared';

import { ModuleService } from '../../core/auth/module.service';
import { PermissionService } from '../../core/auth/permission.service';
import { BreadcrumbComponent } from '../../shared/components/breadcrumb/breadcrumb.component';

interface Card {
  label: string;
  hint: string;
  icon: string;
  route: string;
  queryParams?: Record<string, string>;
  permission: PermissionCode;
  module?: TenantModule | TenantModule[];
}

/**
 * One page that says what each setting is for, in plain words. Masters that
 * belong to a module (suppliers, products, ledgers...) stay in that module's
 * menu; this page only points to them.
 */
@Component({
  selector: 'app-settings-home',
  imports: [MatIconModule, RouterLink, BreadcrumbComponent],
  template: `
    <div class="flex flex-col gap-5">
      <app-breadcrumb [items]="[{ label: 'Settings' }]" />
      <div>
        <h1 class="text-page-title">Settings</h1>
        <p class="text-sm text-gray-500 dark:text-gray-400">Company-wide settings. Each module's own masters are in that module's menu.</p>
      </div>

      @for (section of sections(); track section.title) {
        <section class="flex flex-col gap-2">
          <h2 class="text-sm font-semibold uppercase tracking-wide text-gray-500">{{ section.title }}</h2>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            @for (c of section.cards; track c.label) {
              <a [routerLink]="c.route" [queryParams]="c.queryParams ?? null" class="theme-card flex items-start gap-3 bg-white p-4 hover:border-[var(--app-accent)] dark:bg-gray-900">
                <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"><mat-icon>{{ c.icon }}</mat-icon></span>
                <span>
                  <span class="block font-medium">{{ c.label }}</span>
                  <span class="block text-xs text-gray-500 dark:text-gray-400">{{ c.hint }}</span>
                </span>
              </a>
            }
          </div>
        </section>
      }
    </div>
  `,
})
export class SettingsHomeComponent {
  private readonly permissions = inject(PermissionService);
  private readonly modules = inject(ModuleService);

  private readonly all: Array<{ title: string; cards: Card[] }> = [
    {
      title: 'Company & people',
      cards: [
        { label: 'Users', hint: 'Add staff who can log in, reset passwords', icon: 'group', route: '/settings/users', permission: PERMISSIONS.USER_VIEW },
        { label: 'Roles & Permissions', hint: 'Decide what each role can see and do', icon: 'badge', route: '/settings/roles', permission: PERMISSIONS.ROLE_VIEW },
        { label: 'Financial Years', hint: 'April to March periods used for numbering', icon: 'calendar_month', route: '/settings/financial-years', permission: PERMISSIONS.FINANCIAL_YEAR_VIEW },
      ],
    },
    {
      title: 'Printing & numbering',
      cards: [
        { label: 'Document Numbering', hint: 'Formats like PO-0001, INV-25-0001', icon: 'tag', route: '/settings/document-numbering', permission: PERMISSIONS.NUMBER_CONFIG_VIEW },
        { label: 'Print Layouts', hint: 'Logo, header and columns on printed documents', icon: 'design_services', route: '/settings/document-templates', permission: PERMISSIONS.DOC_TEMPLATE_VIEW },
        { label: 'Terms & Conditions', hint: 'Standard terms printed at the bottom', icon: 'gavel', route: '/settings/terms-conditions', permission: PERMISSIONS.TERMS_SET_VIEW },
      ],
    },
    {
      title: 'Module masters (set up once)',
      cards: [
        { label: 'Purchase masters', hint: 'Suppliers, products, units, GST rates', icon: 'shopping_cart', route: '/purchase/suppliers', permission: PERMISSIONS.SUPPLIER_VIEW, module: 'PURCHASE' },
        { label: 'Stock setup', hint: 'Warehouses and opening stock', icon: 'warehouse', route: '/purchase/warehouses', permission: PERMISSIONS.WAREHOUSE_VIEW, module: 'INVENTORY' },
        { label: 'HR setup', hint: 'Holidays, shifts, salary components, PF/ESI', icon: 'badge', route: '/settings/setup-master', queryParams: { module: 'hrms' }, permission: PERMISSIONS.ATTENDANCE_VIEW, module: ['HRMS', 'PAYROLL'] },
        { label: 'Accounts setup', hint: 'Ledgers, opening balances, books start date', icon: 'account_balance', route: '/accounts/ledgers', permission: PERMISSIONS.ACCOUNTS_VIEW, module: 'ACCOUNTS' },
        { label: 'Setup Wizard', hint: 'Guided first-time setup of every master', icon: 'auto_fix_high', route: '/settings/setup-master', permission: PERMISSIONS.SETUP_MASTER_VIEW },
      ],
    },
  ];

  protected readonly sections = computed(() =>
    this.all
      .map((s) => ({ ...s, cards: s.cards.filter((c) => this.permissions.has(c.permission) && (!c.module || this.modules.has(c.module))) }))
      .filter((s) => s.cards.length > 0),
  );
}
