import type { DocumentType, NumberPatternComponent, NumberResetType } from '@pon/shared';

export interface DocumentNumberConfig {
  id: string | null;
  tenantId: string;
  docType: DocumentType;
  prefix: string;
  includeCustomerCode: boolean;
  includeDivisionCode: boolean;
  includeFinancialYear: boolean;
  separator: string;
  startingNumber: number;
  numberPadding: number;
  resetType: NumberResetType;
  patternComponents: NumberPatternComponent[];
  isActive: boolean;
  isConfigured: boolean;
}
