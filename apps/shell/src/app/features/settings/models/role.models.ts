export interface Role {
  id: string;
  tenantId: string | null;
  code: string;
  name: string;
  isSystem: boolean;
  createdAt: string;
  permissionCount: number;
  memberCount: number;
}

export interface RoleDetail extends Omit<Role, 'permissionCount' | 'memberCount'> {
  permissionCodes: string[];
}

export interface AssignablePermission {
  code: string;
  module: string;
  description: string;
}
