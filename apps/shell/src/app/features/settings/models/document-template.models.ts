import type { TemplateDefinition, TemplateDocumentType, TemplateStatus } from '@pon/shared';

/** A row in the Template Configuration list. */
export interface DocumentTemplateListItem {
  id: string;
  documentType: TemplateDocumentType;
  name: string;
  description: string | null;
  language: string;
  status: TemplateStatus;
  isDefault: boolean;
  publishedVersionId: string | null;
  draftVersionId: string | null;
  updatedAt: string;
  /** Null until the template has been published at least once. */
  publishedVersionNumber: number | null;
  /** How many numbered versions exist — the working draft is not counted. */
  versionCount: number;
}

export interface DocumentTemplateVersionSummary {
  id: string;
  versionNumber: number;
  status: TemplateStatus;
  changeNote: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the designer loads: the template's identity plus its editable draft. */
export interface DocumentTemplateDetail extends Omit<DocumentTemplateListItem, 'publishedVersionNumber' | 'versionCount'> {
  draftDefinition: TemplateDefinition;
  versions: DocumentTemplateVersionSummary[];
}

/** Where a rendered document's design came from, so the preview can say so. */
export type TemplateRenderSource = 'VERSION' | 'PUBLISHED' | 'DRAFT' | 'DEFAULT' | 'BUILT_IN';

export interface TemplateRenderResult {
  /** A self-contained fragment: its own <style> plus the document body. */
  html: string;
  source: TemplateRenderSource;
  versionId: string | null;
  versionNumber: number | null;
  templateName: string | null;
}

export interface SelectableTemplate {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  publishedVersionId: string | null;
  publishedVersionNumber: number | null;
}

export interface DocumentTemplateVersion {
  id: string;
  templateId: string;
  versionNumber: number;
  status: TemplateStatus;
  definition: TemplateDefinition;
  changeNote: string | null;
  publishedAt: string | null;
}
