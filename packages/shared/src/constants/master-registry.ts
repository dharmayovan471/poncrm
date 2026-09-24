import { PERMISSIONS, type PermissionCode } from './permissions';
import type { SetupModule } from './setup-modules';

/**
 * `plain` = code/name/description/isActive (Purchase's original 6 lookups).
 * `system` = the CRM-masters shape, adds sortOrder/isSystem.
 */
export type MasterShape = 'plain' | 'system';

export interface MasterTypeConfig {
  type: string;
  label: string;
  module: SetupModule;
  shape: MasterShape;
  supportsParent?: boolean;
  supportsRate?: boolean;
  /** Employment statuses only — the enum the application branches on, alongside the tenant-editable label. */
  supportsBehaviour?: boolean;
  viewPermission: PermissionCode;
  managePermission: PermissionCode;
}

/**
 * Every *simple* master (existing or new) the Setup Master Wizard serves
 * through one generic table + drawer. Complex masters (Customer, Product,
 * Supplier, Financial Year, Document Numbering, Users, Roles, Warehouse
 * Setup, and the bespoke Logistics/HRMS/Finance/Administration entities
 * listed separately below) keep their own real screens — the wizard step
 * links to those, it never re-implements them.
 */
export const MASTER_REGISTRY = [
  // Organization & Common
  { type: 'locations', label: 'Location', module: 'organization', shape: 'plain', viewPermission: PERMISSIONS.ORG_MASTER_VIEW, managePermission: PERMISSIONS.ORG_MASTER_MANAGE },
  { type: 'departments', label: 'Department', module: 'organization', shape: 'plain', viewPermission: PERMISSIONS.ORG_MASTER_VIEW, managePermission: PERMISSIONS.ORG_MASTER_MANAGE },
  { type: 'uoms', label: 'Unit of Measure', module: 'organization', shape: 'plain', viewPermission: PERMISSIONS.PRODUCT_VIEW, managePermission: PERMISSIONS.PRODUCT_EDIT },
  { type: 'tax-groups', label: 'Tax / GST', module: 'organization', shape: 'plain', supportsRate: true, viewPermission: PERMISSIONS.PRODUCT_VIEW, managePermission: PERMISSIONS.PRODUCT_EDIT },

  // CRM
  { type: 'lead-sources', label: 'Lead Source', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'lead-temperatures', label: 'Lead Temperature', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'customer-types', label: 'Customer Type', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'industries', label: 'Industry', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'customer-origins', label: 'Customer Origin', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'customer-sectors', label: 'Customer Sector', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'activity-types', label: 'Activity Type', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'lost-reasons', label: 'Opportunity Lost/Won Reason', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'product-types', label: 'Requirement Type', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'territories', label: 'Territory', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'sales-teams', label: 'Sales Team', module: 'crm', shape: 'system', viewPermission: PERMISSIONS.CRM_MASTER_VIEW, managePermission: PERMISSIONS.CRM_MASTER_MANAGE },
  { type: 'product-categories', label: 'Product Category', module: 'crm', shape: 'plain', supportsParent: true, viewPermission: PERMISSIONS.PRODUCT_VIEW, managePermission: PERMISSIONS.PRODUCT_EDIT },

  // Marketing
  { type: 'campaign-types', label: 'Campaign Type', module: 'marketing', shape: 'system', viewPermission: PERMISSIONS.MARKETING_MASTER_VIEW, managePermission: PERMISSIONS.MARKETING_MASTER_MANAGE },
  { type: 'marketing-channels', label: 'Communication Type', module: 'marketing', shape: 'system', viewPermission: PERMISSIONS.MARKETING_MASTER_VIEW, managePermission: PERMISSIONS.MARKETING_MASTER_MANAGE },

  // Sales
  { type: 'quotation-types', label: 'Quotation Type', module: 'sales', shape: 'system', viewPermission: PERMISSIONS.SQ_VIEW, managePermission: PERMISSIONS.SQ_EDIT },
  { type: 'sale-order-types', label: 'Sales Order Type', module: 'sales', shape: 'system', viewPermission: PERMISSIONS.SO_VIEW, managePermission: PERMISSIONS.SO_EDIT },
  { type: 'discount-types', label: 'Discount Type', module: 'sales', shape: 'system', viewPermission: PERMISSIONS.SO_VIEW, managePermission: PERMISSIONS.SO_EDIT },
  { type: 'tax-categories', label: 'Tax Category', module: 'sales', shape: 'system', viewPermission: PERMISSIONS.SO_VIEW, managePermission: PERMISSIONS.SO_EDIT },

  // Purchase
  { type: 'supplier-categories', label: 'Supplier Category', module: 'purchase', shape: 'plain', viewPermission: PERMISSIONS.SUPPLIER_VIEW, managePermission: PERMISSIONS.SUPPLIER_EDIT },
  { type: 'supplier-types', label: 'Supplier Type', module: 'purchase', shape: 'plain', viewPermission: PERMISSIONS.SUPPLIER_VIEW, managePermission: PERMISSIONS.SUPPLIER_EDIT },
  { type: 'purchase-request-types', label: 'Purchase Request Type', module: 'purchase', shape: 'system', viewPermission: PERMISSIONS.PR_VIEW, managePermission: PERMISSIONS.PR_EDIT },
  { type: 'grn-types', label: 'GRN Type', module: 'purchase', shape: 'system', viewPermission: PERMISSIONS.GRN_VIEW, managePermission: PERMISSIONS.GRN_CREATE },
  { type: 'purchase-invoice-types', label: 'Purchase Invoice Type', module: 'purchase', shape: 'system', viewPermission: PERMISSIONS.INVOICE_VIEW, managePermission: PERMISSIONS.INVOICE_EDIT },

  // Product & Inventory
  { type: 'brands', label: 'Brand', module: 'inventory', shape: 'plain', viewPermission: PERMISSIONS.PRODUCT_VIEW, managePermission: PERMISSIONS.PRODUCT_EDIT },
  { type: 'product-models', label: 'Model', module: 'inventory', shape: 'system', viewPermission: PERMISSIONS.PRODUCT_VIEW, managePermission: PERMISSIONS.PRODUCT_EDIT },
  { type: 'stock-adjustment-reasons', label: 'Stock Adjustment Reason', module: 'inventory', shape: 'system', viewPermission: PERMISSIONS.STOCK_VIEW, managePermission: PERMISSIONS.STOCK_ADJUST },
  { type: 'opening-stock-types', label: 'Opening Stock Type', module: 'inventory', shape: 'system', viewPermission: PERMISSIONS.STOCK_VIEW, managePermission: PERMISSIONS.OPENING_STOCK_MANAGE },

  // Logistics
  { type: 'delivery-types', label: 'Delivery Type', module: 'logistics', shape: 'system', viewPermission: PERMISSIONS.LOGISTICS_MASTER_VIEW, managePermission: PERMISSIONS.LOGISTICS_MASTER_MANAGE },
  { type: 'shipment-types', label: 'Shipment Type', module: 'logistics', shape: 'system', viewPermission: PERMISSIONS.LOGISTICS_MASTER_VIEW, managePermission: PERMISSIONS.LOGISTICS_MASTER_MANAGE },
  { type: 'vehicle-types', label: 'Vehicle Type', module: 'logistics', shape: 'system', viewPermission: PERMISSIONS.LOGISTICS_MASTER_VIEW, managePermission: PERMISSIONS.LOGISTICS_MASTER_MANAGE },
  { type: 'delivery-statuses', label: 'Delivery Status', module: 'logistics', shape: 'system', viewPermission: PERMISSIONS.LOGISTICS_MASTER_VIEW, managePermission: PERMISSIONS.LOGISTICS_MASTER_MANAGE },
  { type: 'shipment-statuses', label: 'Shipment Status', module: 'logistics', shape: 'system', viewPermission: PERMISSIONS.LOGISTICS_MASTER_VIEW, managePermission: PERMISSIONS.LOGISTICS_MASTER_MANAGE },
  { type: 'dispatch-reasons', label: 'Dispatch Reason', module: 'logistics', shape: 'system', viewPermission: PERMISSIONS.LOGISTICS_MASTER_VIEW, managePermission: PERMISSIONS.LOGISTICS_MASTER_MANAGE },
  { type: 'delivery-priorities', label: 'Delivery Priority', module: 'logistics', shape: 'system', viewPermission: PERMISSIONS.LOGISTICS_MASTER_VIEW, managePermission: PERMISSIONS.LOGISTICS_MASTER_MANAGE },
  { type: 'shipping-address-types', label: 'Shipping Address Type', module: 'logistics', shape: 'system', viewPermission: PERMISSIONS.LOGISTICS_MASTER_VIEW, managePermission: PERMISSIONS.LOGISTICS_MASTER_MANAGE },

  // HRMS
  { type: 'employee-types', label: 'Employee Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'employee-categories', label: 'Employee Category', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'designations', label: 'Designation', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'grades', label: 'Grade', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'employment-statuses', label: 'Employment Status', module: 'hrms', shape: 'system', supportsBehaviour: true, viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'joining-types', label: 'Joining Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  /*
   * Shift is deliberately absent. It stopped being a simple master when it
   * gained timings, grace periods and a weekly-off pattern (§25) — per this
   * file's own rule, a master that complex keeps its own screen at
   * /hrms/shifts rather than being re-implemented in the generic drawer, which
   * would only ever edit its name and silently leave the timings behind.
   */
  { type: 'leave-types', label: 'Leave Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'leave-reasons', label: 'Leave Reason', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'attendance-statuses', label: 'Attendance Status', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'attendance-types', label: 'Attendance Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'overtime-types', label: 'Overtime Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'payroll-frequencies', label: 'Payroll Frequency', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'bank-account-types', label: 'Bank Account Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'shift-types', label: 'Shift Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'holiday-types', label: 'Holiday Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'document-types', label: 'Document Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'employment-types', label: 'Employment Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'exit-reasons', label: 'Exit Reason', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },
  { type: 'exit-types', label: 'Exit Type', module: 'hrms', shape: 'system', viewPermission: PERMISSIONS.HRMS_MASTER_VIEW, managePermission: PERMISSIONS.HRMS_MASTER_MANAGE },

  // Finance
  { type: 'account-groups', label: 'Account Group', module: 'finance', shape: 'system', viewPermission: PERMISSIONS.FINANCE_MASTER_VIEW, managePermission: PERMISSIONS.FINANCE_MASTER_MANAGE },
  { type: 'expense-categories', label: 'Expense Category', module: 'finance', shape: 'system', viewPermission: PERMISSIONS.FINANCE_MASTER_VIEW, managePermission: PERMISSIONS.FINANCE_MASTER_MANAGE },
  { type: 'income-categories', label: 'Income Category', module: 'finance', shape: 'system', viewPermission: PERMISSIONS.FINANCE_MASTER_VIEW, managePermission: PERMISSIONS.FINANCE_MASTER_MANAGE },
  { type: 'cost-centers', label: 'Cost Center', module: 'finance', shape: 'system', viewPermission: PERMISSIONS.FINANCE_MASTER_VIEW, managePermission: PERMISSIONS.FINANCE_MASTER_MANAGE },
  { type: 'profit-centers', label: 'Profit Center', module: 'finance', shape: 'system', viewPermission: PERMISSIONS.FINANCE_MASTER_VIEW, managePermission: PERMISSIONS.FINANCE_MASTER_MANAGE },

  // Administration
  { type: 'notification-types', label: 'Notification Type', module: 'administration', shape: 'system', viewPermission: PERMISSIONS.TEMPLATE_VIEW, managePermission: PERMISSIONS.TEMPLATE_MANAGE },
] as const satisfies readonly MasterTypeConfig[];

export type MasterType = (typeof MASTER_REGISTRY)[number]['type'];

export function isMasterType(value: string): value is MasterType {
  return (MASTER_REGISTRY as readonly MasterTypeConfig[]).some((m) => m.type === value);
}

export function masterConfig(type: string): MasterTypeConfig | undefined {
  return (MASTER_REGISTRY as readonly MasterTypeConfig[]).find((m) => m.type === type);
}

export function mastersForModule(module: SetupModule): MasterTypeConfig[] {
  return (MASTER_REGISTRY as readonly MasterTypeConfig[]).filter((m) => m.module === module);
}
