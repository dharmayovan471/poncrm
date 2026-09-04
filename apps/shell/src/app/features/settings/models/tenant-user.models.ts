export interface TenantUserListItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isTenantAdmin: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roleNames: string[];
}

export interface TenantUserDetail {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isTenantAdmin: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: Array<{ id: string; code: string; name: string }>;
}
