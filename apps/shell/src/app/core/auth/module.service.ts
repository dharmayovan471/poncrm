import { Injectable, computed, inject } from '@angular/core';
import { TENANT_MODULES, type TenantModule } from '@pon/shared';

import { AuthService } from './auth.service';

/** Where each module's menu lands, in the order a tenant's home page is picked. */
const MODULE_LANDING: Array<{ module: TenantModule; route: string }> = [
  { module: 'CRM', route: '/crm/dashboard' },
  { module: 'PURCHASE', route: '/purchase/orders' },
  { module: 'SALES', route: '/sales/orders' },
  { module: 'INVENTORY', route: '/inventory/stock' },
  { module: 'MARKETING', route: '/marketing/campaigns' },
  { module: 'HRMS', route: '/hrms/dashboard' },
  { module: 'PAYROLL', route: '/hrms/dashboard' },
  { module: 'WAREHOUSE', route: '/warehouse/dashboard' },
  { module: 'ACCOUNTS', route: '/accounts' },
  { module: 'SETTINGS', route: '/settings/setup-master' },
];

/**
 * Which product modules this tenant has, as set by the super admin
 * (`tenants.enabled_modules`).
 *
 * Like `PermissionService`, this decides what the UI offers; it is not a
 * security boundary.
 */
@Injectable({ providedIn: 'root' })
export class ModuleService {
  private readonly auth = inject(AuthService);

  private readonly enabled = computed<ReadonlySet<string>>(() => {
    const user = this.auth.user();
    // A super admin, or a session from an API that does not send the list yet, sees everything.
    if (!user || user.bypassesPermissions || !user.tenant?.enabledModules) return new Set(TENANT_MODULES);
    return new Set(user.tenant.enabledModules);
  });

  /** True when the tenant has the module, or at least one of them when given several. */
  has(module: TenantModule | readonly TenantModule[]): boolean {
    const modules = typeof module === 'string' ? [module] : module;
    const enabled = this.enabled();
    return modules.some((m) => enabled.has(m));
  }

  /** Every tenant lands on the common Home screen, which shows only their own modules. */
  landingRoute(): string {
    return MODULE_LANDING.some((entry) => this.has(entry.module)) ? '/home' : '/no-access';
  }
}
