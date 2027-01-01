import { api, download, type QueryParams } from './client';
import { arr, bool, num, numOrNull, rec, refOf, str, text, toPage, type Rec, type RefLite } from './normalize';
import type { Page } from './types';

// Typed from SRS 5.2.2 (Stock) and the data dictionary (4.3). Quantities are in pieces.

export const MOVEMENT_TYPES = ['RECEIVE', 'ISSUE', 'BULK_ISSUE', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUST', 'RETURN'] as const;
export const ADJUSTMENT_REASONS = ['COUNT_CORRECTION', 'DAMAGED', 'EXPIRED', 'WASTAGE', 'RECEIPT_ERROR', 'ISSUE_ERROR', 'THEFT'] as const;
export const REVERSAL_REASONS = ['RECEIPT_ERROR', 'ISSUE_ERROR'] as const;
export const ADJUSTMENT_STATUSES = ['PENDING_APPROVAL', 'APPLIED', 'REJECTED', 'CANCELLED'] as const;
export const COUNT_STATUSES = ['OPEN', 'SUBMITTED', 'APPLIED', 'CANCELLED'] as const;

export interface StockLocation {
  id: string;
  name: string;
  kind: string;
  locationName: string | null;
  responsibleName: string | null;
}

export interface StockLevel {
  id: string;
  itemModel: RefLite & { category: string | null; unit: string | null };
  stockLocation: RefLite;
  quantity: number;
  reorderPoint: number | null;
  below: boolean;
}

export interface StockMovement {
  id: string;
  type: string;
  quantity: number;
  balanceAfter: number | null;
  itemModel: RefLite;
  stockLocation: RefLite;
  reference: string | null;
  performedBy: RefLite | null;
  recipient: string | null;
  occurredAt: string | null;
  reasonCode: string | null;
  reversesMovementId: string | null;
  reversed: boolean;
  note: string | null;
}

export interface StockAdjustment {
  id: string;
  number: number;
  stockLocation: RefLite;
  itemModel: RefLite;
  delta: number;
  reasonCode: string;
  status: string;
  valueAmount: number | null;
  requestedBy: RefLite | null;
  decidedBy: RefLite | null;
  decidedAt: string | null;
  createdAt: string | null;
  note: string | null;
  rejectionReason: string | null;
  reversesMovementId: string | null;
}

export interface StockCountLine {
  id: string;
  itemModel: RefLite;
  expectedQty: number;
  countedQty: number | null;
  variance: number | null;
  note: string | null;
}

export interface StockCount {
  id: string;
  stockLocation: RefLite;
  periodMonth: string | null;
  status: string;
  countedBy: RefLite | null;
  startedAt: string | null;
  submittedAt: string | null;
  varianceValue: number | null;
  lineCount: number;
  lines: StockCountLine[];
}

const itemRef = (o: Rec): RefLite => {
  const m = rec(o.itemModel);
  const id = text(o.itemModelId ?? m.id);
  const name = [str(m.manufacturer), str(m.name)].filter(Boolean).join(' ') || str(o.itemName) || str(o.itemModelName) || id;
  return { id, name };
};
const locRef = (o: Rec): RefLite => refOf(o, 'stockLocation', 'locationName') ?? { id: '', name: '' };

export const stockLocationOf = (r: Rec): StockLocation => ({
  id: text(r.id),
  name: text(r.name),
  kind: text(r.kind, 'STORE'),
  locationName: str(rec(r.location).name ?? r.locationName),
  responsibleName: str(r.responsibleName) ?? str(rec(r.responsiblePerson).name),
});

export function levelOf(r: Rec): StockLevel {
  const m = rec(r.itemModel);
  const quantity = num(r.quantity);
  const reorderPoint = numOrNull(r.reorderPoint ?? m.reorderPoint);
  return {
    id: text(r.id, `${text(r.itemModelId)}:${text(r.stockLocationId)}`),
    itemModel: { ...itemRef(r), category: str(rec(m.category).name ?? m.categoryName ?? r.categoryName), unit: str(m.unit ?? r.unit) },
    stockLocation: locRef(r),
    quantity,
    reorderPoint,
    below: r.belowReorder === undefined && r.below === undefined ? reorderPoint !== null && quantity <= reorderPoint : bool(r.belowReorder ?? r.below),
  };
}

export function movementOf(r: Rec): StockMovement {
  const recipient = rec(r.recipientUser);
  return {
    id: text(r.id),
    type: text(r.type),
    quantity: num(r.quantity),
    balanceAfter: numOrNull(r.balanceAfter),
    itemModel: itemRef(r),
    stockLocation: locRef(r),
    reference: str(r.reference),
    performedBy: refOf(r, 'performedBy'),
    recipient: str(r.recipientName) ?? str(recipient.name),
    occurredAt: str(r.occurredAt ?? r.createdAt),
    reasonCode: str(r.reasonCode),
    reversesMovementId: str(r.reversesMovementId),
    reversed: bool(r.reversed) || !!str(r.reversedById) || !!r.reversal,
    note: str(r.note),
  };
}

export function adjustmentOf(r: Rec): StockAdjustment {
  return {
    id: text(r.id),
    number: num(r.number),
    stockLocation: locRef(r),
    itemModel: itemRef(r),
    delta: num(r.delta),
    reasonCode: text(r.reasonCode),
    status: text(r.status, 'PENDING_APPROVAL'),
    valueAmount: numOrNull(r.valueAmount),
    requestedBy: refOf(r, 'requestedBy'),
    decidedBy: refOf(r, 'decidedBy'),
    decidedAt: str(r.decidedAt),
    createdAt: str(r.createdAt),
    note: str(r.note),
    rejectionReason: str(r.rejectionReason),
    reversesMovementId: str(r.reversesMovementId),
  };
}

export function countOf(r: Rec): StockCount {
  const lines = arr(r.lines ?? r.stockCountLinesByStockCount ?? r.stockCountLines).map((l): StockCountLine => ({
    id: text(l.id),
    itemModel: itemRef(l),
    expectedQty: num(l.expectedQty),
    countedQty: numOrNull(l.countedQty),
    variance: numOrNull(l.variance),
    note: str(l.note),
  }));
  return {
    id: text(r.id),
    stockLocation: locRef(r),
    periodMonth: str(r.periodMonth ?? r.month),
    status: text(r.status, 'OPEN'),
    countedBy: refOf(r, 'countedBy'),
    startedAt: str(r.startedAt),
    submittedAt: str(r.submittedAt),
    varianceValue: numOrNull(r.varianceValue),
    lineCount: lines.length || num(r.lineCount),
    lines,
  };
}

export interface ReceiveBody {
  stockLocationId: string;
  lines: { itemModelId: string; quantity: number; unit: 'PACK' | 'PIECE'; unitCost: string }[];
  reference: string;
}
export interface IssueBody {
  stockLocationId: string;
  itemModelId: string;
  quantity: number;
  recipientUserId?: string;
  recipientStockLocationId?: string;
  reference: string;
}
export interface BulkIssueBody {
  fromStockLocationId: string;
  toPantryId: string;
  recipientName: string;
  recipientUserId?: string;
  lines: { itemModelId: string; quantity: number }[];
}
export interface TransferBody {
  fromStockLocationId: string;
  toStockLocationId: string;
  lines: { itemModelId: string; quantity: number }[];
  reason: string;
}
export interface AdjustmentBody {
  stockLocationId: string;
  itemModelId: string;
  delta: number;
  reasonCode: string;
  note: string;
  attachmentId?: string;
}

export const stockApi = {
  locations: async (query: QueryParams = {}): Promise<StockLocation[]> => toPage(await api.get<unknown>('/stock-locations', query), stockLocationOf).items,
  levels: async (query: QueryParams): Promise<Page<StockLevel>> => toPage(await api.get<unknown>('/stock/levels', query), levelOf),
  movements: async (query: QueryParams): Promise<Page<StockMovement>> => toPage(await api.get<unknown>('/stock/movements', query), movementOf),
  exportMovements: (query: QueryParams) => download('/stock/movements/export', { query }),
  receive: (b: ReceiveBody) => api.post<unknown>('/stock/receive', b),
  issue: (b: IssueBody) => api.post<unknown>('/stock/issue', b),
  bulkIssue: (b: BulkIssueBody) => api.post<unknown>('/stock/bulk-issue', b),
  transfer: (b: TransferBody) => api.post<unknown>('/stock/transfer', b),
  reverse: (id: string, b: { reasonCode: string; note: string }) => api.post<unknown>(`/stock/movements/${id}/reverse`, b),
  adjustments: async (query: QueryParams): Promise<Page<StockAdjustment>> => toPage(await api.get<unknown>('/stock/adjustments', query), adjustmentOf),
  createAdjustment: (b: AdjustmentBody) => api.post<unknown>('/stock/adjustments', b),
  decideAdjustment: (id: string, b: { decision: 'APPROVE' | 'REJECT'; comment: string }) => api.post<unknown>(`/stock/adjustments/${id}/decision`, b),
  counts: async (query: QueryParams): Promise<Page<StockCount>> => toPage(await api.get<unknown>('/stock/counts', query), countOf),
  count: async (id: string): Promise<StockCount> => countOf(rec(await api.get<unknown>(`/stock/counts/${id}`))),
  createCount: (b: { stockLocationId: string; month: string }) => api.post<unknown>('/stock/counts', b).then((r) => countOf(rec(r))),
  saveCountLines: (id: string, lines: { lineId: string; countedQty: number; note?: string }[]) => api.put<unknown>(`/stock/counts/${id}/lines`, { lines }),
  submitCount: (id: string) => api.post<unknown>(`/stock/counts/${id}/submit`),
  createLocation: (b: { name: string; kind: string; locationId: string; responsiblePersonId?: string; responsibleName?: string }) => api.post<unknown>('/stock-locations', b),
};
