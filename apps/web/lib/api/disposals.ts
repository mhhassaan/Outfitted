import type { AssetStatus, WipeMethod } from './assets';
import { api, type QueryParams } from './client';
import type { Page } from './types';

export const DISPOSAL_METHODS = ['RESALE', 'DONATION', 'SCRAP', 'WRITE_OFF'] as const;
export const DISPOSAL_STATUSES = ['PROPOSED', 'APPROVED', 'REJECTED', 'COMPLETED'] as const;
export type DisposalMethod = (typeof DISPOSAL_METHODS)[number];

export interface Disposal {
  id: string;
  assetId: string;
  asset: { id: string; tag: string; displayName: string; status: AssetStatus; disposalPending: boolean; requiresDataWipe: boolean };
  method: DisposalMethod;
  status: (typeof DISPOSAL_STATUSES)[number];
  reason: string;
  proposedById: string;
  proposedBy: { id: string; name: string };
  proposedAt: string;
  approvedById: string | null;
  approvedBy: { id: string; name: string } | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  dataWipeMethod: WipeMethod | null;
  wipeDoneById: string | null;
  wipeDoneBy: { id: string; name: string } | null;
  wipeDoneAt: string | null;
  wipeNote: string | null;
  proceeds?: string | null;
  currency: string | null;
  counterparty: string | null;
  certificateAttachmentId: string | null;
  certificateAttachment: { id: string; fileName: string } | null;
  bookValueAtDisposal?: string | null;
  gainOrLoss?: string | null;
  policeReportRef: string | null;
  lastSeenAt: string | null;
  dataAtRisk: boolean;
  completedAt: string | null;
  costMasked?: boolean;
  canManage?: boolean;
}

export interface DisposalPage extends Page<Disposal> {
  totals: { proceeds: string; gainOrLoss: string } | null;
}

export interface LossReportInput {
  reason: string;
  theft?: boolean;
  policeReportRef?: string;
  lossAttachmentId?: string;
  lastSeenAt?: string;
}

export const disposalsApi = {
  list: (query: QueryParams) => api.get<DisposalPage>('/disposals', query),
  get: (id: string) => api.get<Disposal>(`/disposals/${id}`),
  propose: (body: { assetId: string; reason: string; method: DisposalMethod }) => api.post<Disposal>('/disposals', body),
  wipe: (id: string, body: { dataWipeMethod: WipeMethod; wipeDoneById: string; wipeDoneAt: string; note?: string }) => api.post<Disposal>(`/disposals/${id}/wipe`, body),
  complete: (id: string, body: { reason: string; proceeds: string; currency?: string; counterparty?: string; certificateAttachmentId?: string }) =>
    api.post<Disposal>(`/disposals/${id}/complete`, body),
  reportLost: (assetId: string, body: LossReportInput) => api.post<Disposal>(`/assets/${assetId}/report-lost`, body),
};
