import { api, download, type QueryParams } from './client';
import type { Page } from './types';

// ---- employees (apps/api/src/employees) ---------------------------------------------------------------------------

export const EMPLOYMENT_TYPES = ['EMPLOYEE', 'INTERN', 'CONTRACTOR', 'CONSULTANT'] as const;
export const USER_STATUSES = ['ACTIVE', 'NOTICE', 'INACTIVE'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export interface Ref {
  id: string;
  name: string;
}

export interface Employee {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  status: string;
  employmentType: EmploymentType;
  contractEndsAt: string | null;
  jobTitle: string | null;
  joinedAt: string;
  leftAt: string | null;
  department: Ref | null;
  manager: Ref | null;
  floor: Ref;
  desk: Ref | null;
  deskOnOtherFloor: boolean;
  flagged?: boolean;
}

export interface AssetHolding {
  assignmentId: string;
  assetId: string;
  tag: string;
  disposalPending: boolean;
  serial: string | null;
  itemModel: string;
  category: string;
  deskBound: boolean;
  status: string;
  condition: string;
  assignedAt: string;
  acknowledgedAt: string | null;
  cost?: string;
}
export interface SeatHolding {
  seatId: string;
  licenseId: string;
  product: string;
  assignedAt: string;
  accessGrantedAt: string | null;
  accessRemovedAt: string | null;
}
export interface LoanHolding {
  loanId: string;
  assetId: string;
  tag: string;
  disposalPending: boolean;
  itemModel: string;
  status: string;
  loanedAt: string;
  dueAt: string | null;
}
export interface TicketHolding {
  ticketId: string;
  number: number;
  assetTag: string;
  title: string;
  status: string;
  priority: string;
  role: 'ASSIGNEE' | 'REPORTER';
}
export interface Holdings {
  assets: AssetHolding[];
  seats: SeatHolding[];
  loans: LoanHolding[];
  openTickets: TicketHolding[];
}

export interface EventSummary {
  id: string;
  type: EventType;
  status: string;
  effectiveDate: string;
  completedAt: string | null;
  createdAt: string;
  /** Requests that the event made (the kit request of a joiner, the return request of a leaver). */
  requests?: { id: string; number: number; kind: string; status: string }[];
}

export interface EmployeeDetail extends Employee {
  phone: string | null;
  holdings: Holdings;
  events: EventSummary[];
}

export interface TreeNodeFlat {
  userId: string;
  name: string;
  employeeCode: string;
  managerId: string | null;
  status: string;
  departmentId: string | null;
}
export interface OrgTree {
  nodes: TreeNodeFlat[];
  /** Each cycle is a list of user ids in walking order. */
  cycles: string[][];
  orphans: { userId: string; name: string; reason: 'NO_MANAGER' | 'MANAGER_INACTIVE' | 'MANAGER_MISSING' }[];
}

export interface ContractRow extends Employee {
  daysLeft: number;
  holdingsCount: number;
  leaverEvent: { id: string; status: string } | null;
}

export interface HoldingsSheet {
  generatedAt: string;
  employee: { id: string; name: string; employeeCode: string; department: string | null; status: string; leftAt: string | null };
  assets: { tag: string; model: string; serial: string | null; assignedAt: string }[];
  seats: { product: string; assignedAt: string }[];
  loans: { tag: string; model: string; loanedAt: string; dueAt: string | null }[];
  signatures: string[];
}

export const employeesApi = {
  list: (query: QueryParams) => api.get<Page<Employee>>('/employees', query),
  detail: (id: string) => api.get<EmployeeDetail>(`/employees/${id}`),
  holdings: (id: string) => api.get<Holdings>(`/users/${id}/holdings`),
  tree: (query: QueryParams) => api.get<OrgTree>('/employees/tree', query),
  sheet: (id: string) => api.get<HoldingsSheet>(`/employees/${id}/holdings-sheet`),
  sheetPdf: (id: string) => download(`/employees/${id}/holdings-sheet/pdf`),
  contractsEnding: (query: QueryParams) => api.get<Page<ContractRow>>('/users/contracts-ending', query),
  bulkDepartment: (body: { userIds: string[]; departmentId: string; reason: string }) => api.post<{ changed: number }>('/users/bulk-department', body),
};

// ---- users (create and edit go through /users) --------------------------------------------------------------------

export interface CreateUserBody {
  name: string;
  email: string;
  employeeCode: string;
  departmentId?: string;
  managerId?: string;
  floorLocationId: string;
  deskLocationId?: string;
  jobTitle?: string;
  phone?: string;
  joinedAt: string;
  employmentType?: EmploymentType;
  contractEndsAt?: string;
  roleIds?: string[];
}

export interface UserRecord {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  status: string;
  departmentId: string | null;
  managerId: string | null;
  floorLocationId: string;
  deskLocationId: string | null;
  jobTitle: string | null;
  phone: string | null;
  joinedAt: string;
  leftAt: string | null;
  employmentType: EmploymentType;
  contractEndsAt: string | null;
  roles: { id: string; code: string; name: string }[];
}

export const usersApi = {
  get: (id: string) => api.get<UserRecord>(`/users/${id}`),
  list: (query: QueryParams) => api.get<Page<UserRecord>>('/users', query),
  create: (body: CreateUserBody) => api.post<{ user: UserRecord; temporaryPassword?: string }>('/users', body),
  update: (id: string, body: Record<string, unknown>) => api.patch<UserRecord>(`/users/${id}`, body),
};

// ---- employee events -------------------------------------------------------------------------------------------------

export type EventType = 'JOINER' | 'LEAVER' | 'MOVER';

export interface EmployeeEvent {
  id: string;
  type: EventType;
  status: string;
  user: { id: string; name: string; employeeCode: string; status: string };
  effectiveDate: string;
  createdById: string | null;
  fromDepartmentId: string | null;
  toDepartmentId: string | null;
  fromManagerId: string | null;
  toManagerId: string | null;
  fromFloorLocationId: string | null;
  toFloorLocationId: string | null;
  toDeskLocationId: string | null;
  kitId: string | null;
  itSignedById: string | null;
  itSignedAt: string | null;
  adminSignedById: string | null;
  adminSignedAt: string | null;
  appliedAt: string | null;
  completedAt: string | null;
  note: string | null;
  createdAt: string;
}

export interface KitLine {
  itemModelId?: string | null;
  softwareLicenseId?: string | null;
  name?: string;
  label?: string;
  quantity?: number;
  [k: string]: unknown;
}
export interface ResolvedKit {
  kitId: string | null;
  kitName: string | null;
  source?: string;
  lines: KitLine[];
  [k: string]: unknown;
}

export interface JoinerPreview {
  userId: string;
  employmentType: string;
  kit: ResolvedKit;
  requestWillBePreApproved: boolean;
}

export interface MoverPreview {
  userId: string;
  deskBound: { staysWithDesk: boolean; items: AssetHolding[] };
  staysWithEmployee: AssetHolding[];
  kitDiff: { add: KitLine[]; remove: KitLine[] };
  newKitId: string | null;
  seatsToRevoke: SeatHolding[];
}

export interface CreateEventBody {
  type: EventType;
  userId: string;
  effectiveDate: string;
  kitId?: string;
  toFloorLocationId?: string;
  toDeskLocationId?: string;
  toDepartmentId?: string;
  toManagerId?: string;
  note?: string;
}

export interface VacantDesk {
  id: string;
  name: string;
  code: string | null;
  path: string;
  floor: string | null;
}

export interface ClearanceLineRef {
  id: string;
  kind: 'ASSET' | 'LICENSE_SEAT' | 'LOAN';
  status: string;
  note: string | null;
  closedAt: string | null;
  label: string;
  inRepair: boolean;
  seatRevoked?: boolean;
  seatAccessRemoved?: boolean;
}

export interface ClearanceDetail {
  event: EmployeeEvent;
  lines: ClearanceLineRef[];
  signoffs: { it: { userId: string; name: string; at?: string } | null; admin: { userId: string; name: string; at?: string } | null };
  departureOpen: number;
  canClear: boolean;
}

export interface ClearanceRow {
  eventId: string;
  status: string;
  user: { id: string; name: string; employeeCode: string; status: string };
  lastWorkingDay: string;
  daysLeft: number;
  overdue: boolean;
  linesTotal: number;
  linesOpen: number;
  itSigned: boolean;
  adminSigned: boolean;
}

export type Replacement = { userId: string; name: string } | null;
export interface DepartureChecklist {
  eventId: string;
  userId: string;
  open: number;
  reports: { userId: string; name: string; status: string; replacement: Replacement; suggested: Replacement }[];
  departmentsHeaded: { departmentId: string; name: string; replacement: { userId: string | null; name: string | null } | null }[];
  tickets: { ticketId: string; number: number; title: string; assetTag: string; replacement: Replacement }[];
  licenses: { licenseId: string; name: string; replacement: Replacement }[];
  stockContacts: { stockLocationId: string; name: string; replacement: Replacement }[];
  openRequests: { requestId: string; number: number; kind: string; status: string; action: string }[];
  reservations: { reservationId: string; model: string; status: string; action: string }[];
  pendingApprovals: { approvalId: string; subjectType: string; subjectId: string; stepOrder: number; replacement: Replacement }[];
  delegations: { delegationId: string }[];
  resolved: Record<string, number>;
}

export interface DepartureReassignBody {
  reports?: { userId: string; newManagerId: string }[];
  reportsToLeaversManager?: boolean;
  departments?: { departmentId: string; newHeadId: string | null; reason?: string }[];
  tickets?: { ticketId: string; assigneeId: string }[];
  licenses?: { licenseId: string; newOwnerId: string }[];
  stockContacts?: { stockLocationId: string; newContactId: string }[];
  approvalsTo?: string;
}

export const LINE_STATUSES = ['OPEN', 'RETURNED', 'RETURNED_DAMAGED', 'MISSING', 'WAIVED', 'ESCALATED_HR'] as const;

export const eventsApi = {
  list: (query: QueryParams) => api.get<Page<EmployeeEvent>>('/employee-events', query),
  get: (id: string) =>
    api.get<
      EmployeeEvent & { clearanceLines: unknown[]; requests: { id: string; number: number; kind?: string; status?: string }[]; reassignments: { kind: string; status: string; count: number }[] }
    >(`/employee-events/${id}`),
  create: (body: CreateEventBody) => api.post<EmployeeEvent>('/employee-events', body),
  cancel: (id: string, reason: string) => api.post<EmployeeEvent>(`/employee-events/${id}/cancel`, { reason }),
  vacantDesks: (query: QueryParams) => api.get<VacantDesk[]>('/employee-events/vacant-desks', query),
  joinerPreview: (query: QueryParams) => api.get<JoinerPreview>('/employee-events/joiner-preview', query),
  moverPreview: (query: QueryParams) => api.get<MoverPreview>('/employee-events/mover-preview', query),
  departure: (id: string) => api.get<DepartureChecklist>(`/employee-events/${id}/departure`),
  reassign: (id: string, body: DepartureReassignBody) =>
    api.post<{ resolved: Record<string, number>; remaining: number; checklist: DepartureChecklist }>(`/employee-events/${id}/departure/reassign`, body),
  clearance: (id: string) => api.get<ClearanceDetail>(`/employee-events/${id}/clearance`),
  signoff: (id: string, body: { side: 'IT' | 'ADMIN'; note?: string }) => api.post<EmployeeEvent>(`/employee-events/${id}/signoff`, body),
  clear: (id: string) => api.post<EmployeeEvent>(`/employee-events/${id}/clear`),
  patchLine: (lineId: string, body: { status: string; note?: string; dataWipeMethod?: string }) => api.patch<unknown>(`/clearance-lines/${lineId}`, body),
  clearances: (query: QueryParams) => api.get<Page<ClearanceRow>>('/clearances', query),
};

// ---- lookups used by the people forms ----------------------------------------------------------------------------------

export interface DepartmentRef {
  id: string;
  code: string;
  name: string;
  headId: string | null;
  headName: string | null;
  archivedAt: string | null;
}
export interface LocationRef {
  id: string;
  parentId: string | null;
  type: string;
  name: string;
  code: string | null;
  path: string;
  archivedAt: string | null;
}

export const lookupsApi = {
  departments: (query: QueryParams = {}) => api.get<Page<DepartmentRef>>('/departments', { pageSize: 100, sort: 'name:asc', ...query }),
  floors: (query: QueryParams = {}) => api.get<Page<LocationRef>>('/locations', { pageSize: 100, 'filter[type]': 'FLOOR', ...query }),
  people: (q: string, extra: QueryParams = {}) => api.get<Page<Employee>>('/employees', { q, pageSize: 20, status: 'ACTIVE', ...extra }),
  roles: () => api.get<Page<{ id: string; code: string; name: string }>>('/roles', { pageSize: 100 }),
};
