import type { AttachmentScope, FeasibilityStatus, QuestionType } from '@pon/shared';

export interface ProductRequirement {
  id: string;
  leadId: string | null;
  opportunityId: string | null;
  productTypeId: string | null;
  productTypeName: string | null;
  productId: string | null;
  productName: string | null;
  productCode: string | null;
  /** The product's own SKU / Case Model No. — auto-loaded from the selected product, never entered directly. */
  productSku: string | null;
  quantity: string | null;
  estimatedUnitPrice: string | null;
  uomId: string | null;
  uomName: string | null;
  description: string | null;
  requirementDate: string | null;
  remarks: string | null;
  feasibilityStatus: FeasibilityStatus;
  feasibilityNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionOption {
  value: string;
  label: string;
}

export interface FileConfig {
  allowMultiple: boolean;
  maxSizeMb: number;
  allowedExtensions: string[];
}

/** Which tier a resolved question came from — a requirement line's questionnaire is the union of both, type-tier first. */
export type QuestionTier = 'PRODUCT_TYPE' | 'PRODUCT';

export interface ProductQuestion {
  id: string;
  templateId: string;
  questionCode: string;
  question: string;
  questionType: QuestionType;
  options: QuestionOption[] | null;
  fileConfig: FileConfig | null;
  placeholder: string | null;
  helpText: string | null;
  isRequired: boolean;
  displayOrder: number;
  isActive: boolean;
  /** Only present on questions resolved for a requirement line (via `listQuestions`), not on a template's own question list. */
  tier?: QuestionTier;
  templateName?: string;
}

export interface ProductQuestionTemplate {
  id: string;
  tenantId: string;
  productTypeId: string | null;
  productTypeName: string | null;
  productId: string | null;
  productName: string | null;
  productCode: string | null;
  templateName: string;
  description: string | null;
  isActive: boolean;
  questionCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type AnswerValue = string | number | boolean | string[] | null;

export interface ProductRequirementAnswer {
  id: string;
  productRequirementId: string;
  questionId: string;
  valueText: string | null;
  valueNumber: string | null;
  valueDate: string | null;
  valueTimestamp: string | null;
  valueJson: string[] | null;
}

export interface Attachment {
  id: string;
  scope: AttachmentScope;
  leadId: string | null;
  opportunityId: string | null;
  productRequirementId: string | null;
  answerId: string | null;
  fileName: string;
  mimeType: string | null;
  fileSizeBytes: number | null;
  uploadedBy: string | null;
  createdAt: string;
}
