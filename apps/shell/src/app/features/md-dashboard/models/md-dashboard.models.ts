/** Any panel sourced from a module the caller may lack rights to. */
export interface Restrictable {
  restricted: boolean;
}

export interface MdAlert {
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  category: string;
  message: string;
  value: number | null;
  route: string;
  score: number;
}

export interface HealthComponent {
  key: string;
  label: string;
  weight: number;
  score: number;
}

export interface MdDashboard {
  generatedAt: string;
  fyLabel: string;

  executiveKpis: {
    revenue: { total: string; previousPeriod: string; growthPercent: number | null; dealsWon: number };
    grossProfitApprox: { revenue: string; purchaseSpend: string; approxGrossProfit: string; approxMarginPercent: number | null } | null;
    purchase: { total: string; currentMonth: string; pendingApprovalOrders: number; supplierOutstanding: string } | null;
    inventory: { stockValue: string; lowStockCount: number; outOfStockCount: number } | null;
  };

  revenueTrend: {
    currentFy: Array<{ month: string; revenue: number; purchase: number; grossProfitApprox: number }>;
    previousFy: Array<{ month: string; revenue: number; purchase: number; grossProfitApprox: number }>;
    fyLabel: string;
    highestMonth: { month: string; revenue: string } | null;
    lowestMonth: { month: string; revenue: string } | null;
    averageMonthlyRevenue: string;
  };

  salesPerformance: {
    funnel: Array<{ stage: string; count: number }>;
    leaderboard: Array<{ owner: string; pipelineValue: string; won: number; wonValue: string; lost: number; winRate: number }>;
    kpis: {
      pipelineValue: string;
      wonDeals: number;
      lostDeals: number;
      wonValue: string;
      averageOrderValue: string | null;
      conversionRate: number;
    };
  };

  /**
   * Deliberately flat, not a discriminated union of "restricted" vs
   * "populated" shapes. Angular's template type-checker only narrows a union
   * on the exact expression tested in `@if` — `@if (can('crm'))` calls a
   * component method, not the same expression as `d.crm.restricted`, so the
   * compiler would still see the narrower branch and reject `d.crm.kpis`
   * inside the block. Every field below is optional instead, which is
   * exactly how the template already guards every access with `?.` — the
   * `restricted` flag decides what to render, the type system stays out of
   * the way of a check the compiler cannot actually perform for us.
   */
  crm: Restrictable & {
    kpis?: {
      totalLeads: number;
      hotLeads: number;
      qualifiedLeads: number;
      overdueFollowUps: number;
      openOpportunities: number;
      pipelineValue: string;
    };
    funnel?: unknown[];
    salespeople?: unknown[];
  };
  marketing: Restrictable & {
    kpis?: {
      totalCampaigns: number;
      leadsGenerated: number;
      costPerLead: string | null;
      actualSpend: string;
      revenue: string;
      roi: number | null;
    };
    byChannel?: unknown[];
  };

  purchase: Restrictable & {
    summary?: {
      totalPurchase: number;
      currentMonthPurchase: number;
      pendingApprovalOrders: number;
      supplierOutstanding: number;
      supplierOverdue: number;
    };
    bySupplier?: Array<{ supplierName: string; value: number }>;
  };

  inventory: Restrictable & {
    summary?: { totalStockValue: number; lowStockCount: number; outOfStockCount: number; activeProducts: number };
    byWarehouse?: Array<{ warehouseName: string; value: number }>;
    byCategory?: Array<{ categoryName: string; value: number }>;
    lowStock?: unknown[];
  };

  warehouseComparison: Array<{
    id: string;
    name: string;
    code: string;
    stockValue: string;
    quantity: number;
    lowStockCount: number;
    utilizationPercent: number | null;
  }>;

  deadStock: {
    sinceDays: number;
    totalValue: string;
    totalCount: number;
    items: Array<{ productId: string; productName: string; sku: string; warehouseName: string; quantity: number; stockValue: string }>;
  };

  payables: Restrictable & {
    total?: string;
    invoiceCount?: number;
    overdue?: string;
    aging?: { current: string; d0to30: string; d31to60: string; d61to90: string; d90plus: string };
    topSuppliers?: Array<{ supplierId: string; supplierName: string; outstanding: string; overdue: string; invoiceCount: number }>;
  };

  topCustomers: Array<{ customerId: string; customerName: string; revenue: string; orders: number }>;
  topSuppliers: Array<{ supplierId: string; supplierName: string; purchase: string; orders: number; outstanding: string }>;
  topCampaigns: Array<{ campaignNumber: string; campaignName: string; leads: number; spend: number; costPerLead: number | null }>;

  alerts: MdAlert[];
  actionCenter: MdAlert[];

  businessHealth: { score: number; status: string; components: HealthComponent[] };

  notAvailable: {
    receivables: string;
    hrms: string;
    payroll: string;
    logistics: string;
    cashFlow: string;
    targetVsAchievement: string;
  };
}

export interface MdDashboardFilters {
  dateFrom?: string;
  dateTo?: string;
  warehouseId?: string;
  salesTeamId?: string;
  assignedTo?: string;
}
