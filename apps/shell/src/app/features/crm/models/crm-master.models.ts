import type { LeadBehaviour } from '@pon/shared';

/**
 * One row shape covers all ten CRM masters. Fields a given master does not
 * carry simply arrive absent — the backend drops what does not apply.
 */
export interface CrmMasterRow {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  /** Seeded defaults. Renameable, but worth marking so nobody wonders where they came from. */
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;

  // Lead status / stage
  behaviour?: LeadBehaviour;
  isDefault?: boolean;
  colour?: string | null;
  probabilityPercent?: string | null;

  // Territory / sales team
  region?: string | null;
  managerId?: string | null;
  territoryId?: string | null;
}

export interface SalesTeamMember {
  id: string;
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  isLead: boolean;
}
