import type { ConsentChannel, ConsentSource, ConsentStatus, SegmentSubject } from '@pon/shared';

export interface Segment {
  id: string;
  code: string;
  name: string;
  description: string | null;
  subjectType: SegmentSubject;
  criteria: Record<string, unknown>;
  isActive: boolean;
  createdAt: string;
}

export interface SegmentPreviewRow {
  id: string;
  name: string;
  reference: string | null;
  email: string | null;
  mobile: string | null;
  company: string | null;
}

export interface ConsentBreakdown {
  optedIn: number;
  optedOut: number;
  /** People with no recorded decision — reported, never silently assumed. */
  withoutConsent: number;
}

export interface SegmentPreview {
  segment: Segment;
  total: number;
  reachable: number;
  channel: ConsentChannel | null;
  consent: ConsentBreakdown | null;
  sample: SegmentPreviewRow[];
}

export interface ApplySegmentResult {
  matched: number;
  added: number;
  skippedExisting: number;
  excludedForConsent: number;
  /** Null means the campaign's channel carries no consent obligation. */
  consentChannel: ConsentChannel | null;
}

export interface ConsentRecord {
  id: string;
  leadId: string | null;
  contactId: string | null;
  channel: ConsentChannel;
  status: ConsentStatus;
  source: ConsentSource;
  reason: string | null;
  recordedAt: string;
  leadName?: string | null;
  leadNumber?: string | null;
  contactName?: string | null;
}

export interface ConsentHistory {
  current: Partial<Record<ConsentChannel, { status: ConsentStatus; recordedAt: string; source: ConsentSource }>>;
  history: ConsentRecord[];
}
