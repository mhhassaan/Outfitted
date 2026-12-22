import { api, type QueryParams } from './client';
import type { Page } from './types';
import type { LossReportInput } from './disposals';

// Typed from SRS 5.2.2 "Loans and reservations" and the loan views of apps/api/src/loans.

export const CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'MISSING_PARTS'] as const;
export const WIPE_METHODS = ['CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE'] as const;
export type LoanStage = 'RESERVED' | 'ON_LOAN' | 'OVERDUE' | 'LOST_REVIEW' | 'LOST' | 'RETURNED' | 'CANCELLED';

export interface Loan {
  id: string;
  assetId: string;
  assetTag: string;
  assetStatus: string;
  disposalPending?: boolean;
  pendingDisposalId?: string | null;
  itemModel: { id: string; name: string; manufacturer: string | null };
  category: string;
  requiresDataWipe: boolean;
  borrower: { id: string; name: string; employeeCode: string };
  status: string;
  stage: LoanStage;
  loanedAt: string;
  dueAt: string | null;
  extensionCount: number;
  extendedUntil: string | null;
  returnedAt: string | null;
  conditionOut: string | null;
  conditionIn: string | null;
  dataWipeMethod: string | null;
  overdue: boolean;
  daysOverdue: number;
  overdueStage: number;
  lossReviewPending: boolean;
  holdExpiresAt: string | null;
  reservationId: string | null;
  note: string | null;
  issuedBy: { id: string; name: string } | null;
  receivedBy: { id: string; name: string } | null;
}

export interface PoolModel {
  itemModelId: string;
  name: string;
  manufacturer: string | null;
  category: string;
  total: number;
  available: number;
  held: number;
  onLoan: number;
  inRepair: number;
  waiting: number;
  availableAssets: { id: string; tag: string; condition: string }[];
}

export interface Reservation {
  id: string;
  user: { id: string; name: string; employeeCode: string };
  itemModel: { id: string; name: string; manufacturer: string | null };
  status: string;
  queuedAt: string;
  neededFrom: string | null;
  neededUntil: string | null;
  expiresAt: string | null;
  note: string | null;
  queuePosition: number;
  loanId: string | null;
  heldAsset: { id: string; tag: string } | null;
}

export interface LoanCalendar {
  itemModel: { id: string; name: string };
  poolEligible: boolean;
  poolSize: number;
  from: string;
  to: string;
  days: { date: string; activeLoans: number; heldReservations: number; free: number }[];
  loans: { id: string; kind: 'LOAN' | 'HOLD'; status: string; from: string; to: string; asset: { id: string; tag: string }; borrower: { id: string; name: string } }[];
  queue: Reservation[];
}

export interface ReturnLoanResult extends Loan {
  assetStatus: string;
  needsWipe: boolean;
  maintenanceTicket: { id: string; number: number } | null;
  offeredReservations: { reservationId: string; userId: string; assetTag: string }[];
}

export const loansApi = {
  list: (query: QueryParams) => api.get<Page<Loan>>('/loans', query),
  pool: () => api.get<{ models: PoolModel[] }>('/loans/pool'),
  checkout: (body: { assetId: string; borrowerId: string; conditionOut: string; dueAt?: string; note?: string }) => api.post<Loan>('/loans/checkout', body),
  acknowledge: (id: string, body: { condition?: string; note?: string }) => api.post<Loan>(`/loans/${id}/acknowledge`, body),
  extend: (id: string, reason: string) => api.post<Loan>(`/loans/${id}/extend`, { reason }),
  returnLoan: (id: string, body: { conditionIn: string; lineStatus?: string; note?: string; dataWipeMethod?: string }) => api.post<ReturnLoanResult>(`/loans/${id}/return`, body),
  recordWipe: (id: string, body: { dataWipeMethod: string }) => api.post<Loan>(`/loans/${id}/wipe`, body),
  markLost: (id: string, reason: string) => api.post<Loan>(`/loans/${id}/mark-lost`, { reason }),
  resolveLost: (id: string, body: { outcome: 'FOUND' | 'WRITE_OFF'; note: string; conditionIn?: string } & Omit<LossReportInput, 'reason'>) => api.post<Loan>(`/loans/${id}/resolve-lost`, body),
  reservations: (query: QueryParams) => api.get<Page<Reservation>>('/loan-reservations', query),
  reserve: (body: { itemModelId: string; neededFrom?: string; neededUntil?: string; note?: string; userId?: string }) => api.post<Reservation>('/loan-reservations', body),
  cancelReservation: (id: string, reason?: string) => api.delete<void>(`/loan-reservations/${id}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`),
  fulfil: (id: string, body: { assetId: string; conditionOut?: string }) => api.post<Loan>(`/loan-reservations/${id}/fulfil`, body),
  calendar: (itemModelId: string, from?: string, to?: string) => api.get<LoanCalendar>('/loan-reservations/calendar', { itemModelId, from, to }),
};
