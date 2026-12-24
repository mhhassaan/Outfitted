/** `Page<T>` of the API (SRS 5.2.1 Pagination). */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type Scope = 'OWN' | 'TEAM' | 'ALL';
export interface Permission {
  code: string;
  scope: Scope;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  employeeCode?: string;
  departmentId?: string | null;
  managerId?: string | null;
  jobTitle?: string | null;
  departmentName?: string | null;
  floorName?: string | null;
  lastLoginAt?: string | null;
}

export interface MenuEntry {
  key: string;
  label: string;
  path: string;
  dynamic?: boolean;
}

export interface Me {
  user: AuthUser;
  roles: { id: string; code: string; name: string }[];
  permissions: Permission[];
  menu: MenuEntry[];
  mustChangePassword: boolean;
}

export interface SortState {
  field: string;
  direction: 'asc' | 'desc';
}

/** Query of a list screen: what the data table keeps in the URL and passes to the API. */
export interface ListParams {
  page: number;
  pageSize: number;
  sort?: SortState | null;
  q?: string;
  filters: Record<string, string[]>;
}
