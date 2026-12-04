/**
 * Product modules a super admin can switch on or off per tenant.
 *
 * Stored on `tenants.enabled_modules`. The tenant app hides navigation and
 * blocks routes for any module not in that list.
 */
export const TENANT_MODULES = [
  'CRM',
  'MARKETING',
  'SALES',
  'PURCHASE',
  'INVENTORY',
  'WAREHOUSE',
  'LOGISTICS',
  'HRMS',
  'PAYROLL',
  'ACCOUNTS',
  'SETTINGS',
] as const;
export type TenantModule = (typeof TENANT_MODULES)[number];

export const TENANT_MODULE_LABELS: Record<TenantModule, string> = {
  CRM: 'CRM',
  MARKETING: 'Marketing',
  SALES: 'Sales',
  PURCHASE: 'Purchase',
  INVENTORY: 'Inventory',
  WAREHOUSE: 'Warehouse Operations',
  LOGISTICS: 'Logistics',
  HRMS: 'HRMS',
  PAYROLL: 'Payroll',
  ACCOUNTS: 'Accounts',
  SETTINGS: 'Settings',
};

/** What a newly created tenant starts with until a super admin changes it. */
export const DEFAULT_TENANT_MODULES: TenantModule[] = ['CRM', 'PURCHASE', 'INVENTORY', 'SETTINGS'];
