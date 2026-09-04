export interface FinancialYear {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}
