import { api, type QueryParams } from './client';
import type { Page } from './types';
import type { Disposal, LossReportInput } from './disposals';

// Typed from SRS 5.2 "Tickets and maintenance schedules" and the API in apps/api/src/maintenance.

export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR', 'RESOLVED', 'CLOSED', 'CANCELLED'] as const;
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const TICKET_TYPES = ['CORRECTIVE', 'PREVENTIVE'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];

interface Ref {
  id: string;
  name: string;
}

export interface Ticket {
  id: string;
  number: number;
  displayNumber: string;
  type: (typeof TICKET_TYPES)[number];
  status: TicketStatus;
  priority: Priority;
  title: string;
  issue: string;
  asset: { id: string; tag: string; status: string; model: string; category: string; holder: Ref | null; disposalPending?: boolean; pendingDisposalId?: string | null };
  warrantyEnd: string | null;
  warrantyActive: boolean;
  reportedBy: Ref;
  assignee: Ref | null;
  vendor: Ref | null;
  warrantyClaim: boolean;
  warrantyClaimRef: string | null;
  diagnosis: string | null;
  resolution: string | null;
  downtimeHours: string | null;
  currency: string;
  costMasked: boolean;
  partsCost: string | null;
  labourCost: string | null;
  totalCost: string | null;
  loaner: { assetId: string; tag: string; model: string } | null;
  recommendRetire: boolean;
  retireDeclinedAt: string | null;
  retireDeclinedReason: string | null;
  cancelReason: string | null;
  schedule: { id: string; title: string } | null;
  openedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  updatedAt: string;
  autoCloseOn: string | null;
  reopenUntil: string | null;
}

export interface TicketDetail extends Omit<Ticket, 'loaner' | 'schedule'> {
  loanerRecipient: Ref | null;
  repairLoan: { id: string; borrower: Ref } | null;
  loanerOffered: boolean;
  loaner: { assetId: string; tag: string; model: string; assignmentId: string | null; issuedAt: string | null; returnedAt: string | null; out: boolean; holder: Ref | null } | null;
  schedule: { id: string; title: string; checklist: string | null; intervalDays: number } | null;
  comments: { id: string; body: string; createdAt: string; author: Ref }[];
  repairOrReplace: {
    recommend: boolean;
    reasons: ('REPAIR_COST_OVER_RATIO' | 'PAST_USEFUL_LIFE')[];
    ratio: number;
    pastUsefulLife: boolean;
    totalRepairCost?: string | null;
    bookValue?: string | null;
    recorded: boolean;
    declined: boolean;
  } | null;
  assetHistory: AssetRepairSummary;
  allowedActions: string[];
  warnings?: string[];
}

export interface AssetRepairSummary {
  assetId: string;
  faultCount: number;
  lastOpenedAt: string | null;
  downtimeHours: string;
  totalCost: string | null;
  costMasked: boolean;
}

export interface Schedule {
  id: string;
  title: string;
  target: { type: 'ASSET' | 'CATEGORY'; id: string; label: string };
  assetId: string | null;
  categoryId: string | null;
  checklist: string | null;
  intervalDays: number;
  nextDueDate: string;
  raiseOn: string;
  lastRunDate: string | null;
  leadDays: number;
  priority: Priority;
  assignee: Ref | null;
  vendor: Ref | null;
  active: boolean;
}

export interface UpdateTicketInput {
  status?: TicketStatus;
  assigneeId?: string | null;
  vendorId?: string | null;
  warrantyClaim?: boolean;
  warrantyClaimRef?: string | null;
  diagnosis?: string | null;
  partsCost?: string;
  labourCost?: string;
  downtimeHours?: string | null;
  resolution?: string;
  priority?: Priority;
  cancelReason?: string;
  returnTo?: 'HOLDER' | 'STOCK';
  dataWipeMethod?: 'CLEAR' | 'PURGE' | 'DESTROY' | 'NOT_APPLICABLE';
  assetInRepair?: boolean;
}

export interface ScheduleInput {
  assetId?: string;
  categoryId?: string;
  title: string;
  checklist?: string;
  intervalDays: number;
  nextDueDate: string;
  leadDays?: number;
  priority?: Priority;
  assigneeId?: string;
  vendorId?: string;
}

export const ticketsApi = {
  list: (query: QueryParams) => api.get<Page<Ticket>>('/tickets', query),
  get: (id: string) => api.get<TicketDetail>(`/tickets/${id}`),
  create: (body: { assetId: string; title?: string; description: string; priority: Priority; type?: 'CORRECTIVE' | 'PREVENTIVE' }) => api.post<TicketDetail>('/tickets', body),
  update: (id: string, body: UpdateTicketInput) => api.patch<TicketDetail>(`/tickets/${id}`, body),
  issueLoaner: (id: string, assetId: string) => api.post<TicketDetail>(`/tickets/${id}/loaner`, { assetId }),
  reportLost: (id: string, body: LossReportInput) => api.post<Disposal>(`/tickets/${id}/report-lost`, body),
  returnLoaner: (id: string) => api.post<TicketDetail>(`/tickets/${id}/loaner/return`, {}),
  close: (id: string, body: { resolution?: string; returnTo?: 'HOLDER' | 'STOCK'; dataWipeMethod?: UpdateTicketInput['dataWipeMethod'] }) => api.post<TicketDetail>(`/tickets/${id}/close`, body),
  cancel: (id: string, reason: string) => api.post<TicketDetail>(`/tickets/${id}/cancel`, { reason }),
  reopen: (id: string, reason: string) => api.post<TicketDetail>(`/tickets/${id}/reopen`, { reason }),
  declineRetire: (id: string, reason: string) => api.post<TicketDetail>(`/tickets/${id}/retire/decline`, { reason }),
  comment: (id: string, body: string) => api.post<{ id: string; body: string; createdAt: string; author: Ref }>(`/tickets/${id}/comments`, { body }),
  assignees: () => api.get<{ items: Ref[] }>('/tickets/assignees'),
  assetSummary: (assetId: string) => api.get<AssetRepairSummary>(`/tickets/asset-summary/${assetId}`),
};

export const schedulesApi = {
  list: (query: QueryParams) => api.get<Page<Schedule>>('/maintenance-schedules', query),
  get: (id: string) => api.get<Schedule>(`/maintenance-schedules/${id}`),
  create: (body: ScheduleInput) => api.post<Schedule>('/maintenance-schedules', body),
  update: (
    id: string,
    body: Partial<Omit<ScheduleInput, 'assetId' | 'categoryId' | 'checklist' | 'assigneeId' | 'vendorId'>> & {
      active?: boolean;
      assigneeId?: string | null;
      vendorId?: string | null;
      checklist?: string | null;
    },
  ) => api.patch<Schedule>(`/maintenance-schedules/${id}`, body),
};
