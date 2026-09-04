export const SETUP_MODULES = [
  'organization',
  'crm',
  'marketing',
  'sales',
  'purchase',
  'inventory',
  'logistics',
  'hrms',
  'finance',
  'administration',
] as const;
export type SetupModule = (typeof SETUP_MODULES)[number];

export const SETUP_MODULE_LABELS: Record<SetupModule, string> = {
  organization: 'Organization & Common',
  crm: 'CRM',
  marketing: 'Marketing',
  sales: 'Sales',
  purchase: 'Purchase',
  inventory: 'Product & Inventory',
  logistics: 'Logistics',
  hrms: 'HRMS',
  finance: 'Finance',
  administration: 'Administration',
};
