import { api, download, request } from './client';
import type { Attachment } from './master';

export const REQUEST_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'SHORT_CLOSED', 'CANCELLED'] as const;
export const ORDER_STATUSES = ['DRAFT', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'SHORT_CLOSED', 'CANCELLED'] as const;
export const RECEIPT_STATUSES = ['POSTED', 'REVERSED'] as const;
export const RETURN_STATUSES = ['OPEN', 'SENT', 'CREDITED', 'REPLACED', 'CLOSED'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const PURCHASE_PATHS = {
  requests: '/purchase-requests',
  orders: '/purchase-orders',
  receipts: '/goods-receipts',
  returns: '/vendor-returns',
};

export interface Named {
  id: string;
  name: string;
}

interface RecordRef {
  id: string;
  number: number;
  status: string;
}

export interface Totals {
  net: string;
  salesTax: string;
  gross: string;
}

export interface PurchaseApproval {
  id: string;
  stepOrder: number;
  status: string;
  approver?: Named | null;
  approverName?: string | null;
  role?: Named | string | null;
  reason?: string | null;
  decidedAt?: string | null;
}

export interface PurchaseEvent {
  id?: string;
  type?: string;
  kind?: string;
  label?: string;
  title?: string;
  status?: string;
  at?: string | null;
  date?: string | null;
  createdAt?: string | null;
  reason?: string | null;
  detail?: string | null;
  href?: string | null;
}

interface ModelRef extends Named {
  categoryKind?: string | null;
  category?: { kind: string } | null;
  unit?: string | null;
  isSerialised?: boolean;
  packSize?: number;
  purchaseUnit?: string | null;
}

interface PurchaseLine {
  id: string;
  itemModelId: string | null;
  softwareLicenseId: string | null;
  itemModel?: ModelRef | null;
  softwareLicense?: Named | null;
  description: string;
  taxRate: string;
}

export interface RequestLine extends PurchaseLine {
  quantity: string;
  estimatedUnitCost: string;
}

export interface OrderLine extends PurchaseLine {
  quantityOrdered: string;
  quantityReceived: string;
  quantityShortClosed: string;
  unitPrice: string;
}

export interface PurchaseQuote {
  id: string;
  vendorId: string;
  vendor?: Named | null;
  quoteRef: string;
  amount: string;
  currency: string;
  validUntil: string | null;
  attachmentId: string | null;
  attachment?: { name: string; origName?: string } | null;
  selected?: boolean;
  isSelected?: boolean;
  note: string | null;
  createdAt?: string;
}

export interface PurchaseRequest extends RecordRef {
  justification: string;
  departmentId: string;
  department?: Named | null;
  vendorId: string | null;
  vendor?: Named | null;
  requesterId: string;
  requester?: Named | null;
  currency: string;
  createdAt: string;
  request?: RecordRef | null;
  submittedAt: string | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  selectedQuoteId: string | null;
  quoteExceptionReason: string | null;
  sourceStockLevelId: string | null;
  requestId: string | null;
  sourceRequestLineId?: string | null;
  sourceSoftwareLicenseId?: string | null;
  totals: Totals;
  lines: RequestLine[];
  quotes: PurchaseQuote[];
  orders: PurchaseOrder[];
  approvals: PurchaseApproval[];
  timeline: PurchaseEvent[];
}

export interface PurchaseOrder extends RecordRef {
  purchaseRequestId: string;
  purchaseRequest?: RecordRef;
  vendor: Named & { withholdingRate?: string };
  vendorMissingNtn: boolean;
  currency: string;
  issuedAt: string | null;
  expectedDelivery: string | null;
  createdAt: string;
  totals: Totals;
  closedShortAt: string | null;
  closedShortReason: string | null;
  closedShortValue: string | null;
  outstandingGross?: string;
  /** Posted receipts added up: the actual invoice figures, null before a receipt. The totals above are what was expected when the order was raised. */
  invoiced: { receiptCount: number; net: string; salesTax: string; gross: string; withholdingTaxAmount: string; netPayable: string } | null;
  shortClosePending: boolean;
  shortCloseApprovals: PurchaseApproval[];
  lines: OrderLine[];
  receipts: GoodsReceipt[];
}

export interface ReceiptLine {
  id: string;
  purchaseOrderLineId: string;
  description?: string;
  quantityReceived: string;
  quantityRejected: string;
  quantityAccepted?: string;
  rejectionReason: string | null;
  unitCost: string;
  taxRate?: string;
  taxAmount?: string;
  serials: string[];
  warrantyEnd: string | null;
  location?: Named | null;
  assets?: { id: string; assetTag?: string; tag?: string }[];
  vendorReturns?: Pick<VendorReturn, 'id' | 'number' | 'status' | 'quantity'>[];
}

export interface GoodsReceipt extends RecordRef {
  purchaseOrderId: string;
  purchaseOrder?: RecordRef & { currency?: string; vendor?: Named };
  orderNumber?: number;
  vendor?: Named;
  vendorMissingNtn?: boolean;
  currency?: string;
  receivedAt: string;
  receivedBy?: { id: string; name?: string; displayName?: string };
  stockLocation?: Named | null;
  invoiceRef: string | null;
  invoiceDate: string | null;
  invoiceSubtotal: string | null;
  invoiceTaxAmount: string | null;
  withholdingTaxRate?: string;
  withholdingTaxAmount: string;
  netPayable?: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  flaggedForReview?: boolean;
  lines: ReceiptLine[];
  attachments?: Attachment[];
}

export interface VendorReturn extends RecordRef {
  status: ReturnStatus;
  vendor: Named;
  purchaseOrderId: string | null;
  goodsReceiptId?: string | null;
  goodsReceiptLineId: string | null;
  itemModelId: string | null;
  stockLocationId: string | null;
  itemModel?: Named | null;
  stockLocation?: Named | null;
  currency?: string;
  quantity: string;
  reason: string;
  debitNoteRef: string | null;
  creditAmount: string | null;
  createdAt: string;
  sentAt: string | null;
  creditedAt: string | null;
  attachments?: Attachment[];
  lines?: { description: string | null }[];
}

export interface RequestBody {
  departmentId: string;
  vendorId?: string | null;
  justification: string;
  currency: string;
  quoteExceptionReason?: string | null;
  lines?: {
    itemModelId?: string;
    softwareLicenseId?: string;
    description: string;
    quantity: number;
    estimatedUnitCost: string;
    taxRate?: string;
  }[];
  sourceStockLevelId?: string;
  requestId?: string;
  sourceRequestLineId?: string;
  sourceSoftwareLicenseId?: string;
}

export interface PriceLine {
  id: string;
  unitPrice: string;
  taxRate?: string;
}

export interface ReceiptBody {
  purchaseOrderId: string;
  invoiceRef: string;
  invoiceDate?: string;
  withholdingTaxRate?: number;
  withholdingTaxAmount?: number;
  stockLocationId?: string;
  lines: {
    purchaseOrderLineId: string;
    quantityReceived: number;
    quantityRejected?: number;
    rejectionReason?: string;
    debitNoteRef?: string;
    unitCost: number;
    inPacks?: boolean;
    serials?: string[];
    warrantyEnd?: string;
    locationId?: string;
  }[];
}

export interface ReturnUpdate {
  status: Exclude<ReturnStatus, 'OPEN'>;
  debitNoteRef?: string;
  creditAmount?: number;
  sentAt?: string;
  creditedAt?: string;
}

export const purchaseRequestsApi = {
  get: (id: string) => api.get<PurchaseRequest>(`/purchase-requests/${id}`),
  create: (body: RequestBody) => api.post<PurchaseRequest>('/purchase-requests', body),
  update: (id: string, body: Partial<RequestBody>) => api.patch<PurchaseRequest>(`/purchase-requests/${id}`, body),
  submit: (id: string) => api.post<PurchaseRequest>(`/purchase-requests/${id}/submit`),
  cancel: (id: string, reason: string) => api.post<PurchaseRequest>(`/purchase-requests/${id}/cancel`, { reason }),
  createOrder: (id: string, vendorId?: string) => api.post<PurchaseOrder>(`/purchase-requests/${id}/create-order`, { vendorId }),
  uploadQuote: (id: string, file: File, body: { vendorId: string; quoteRef: string; amount: string; currency: string; validUntil?: string }) => {
    const fd = new FormData();
    fd.set('file', file);
    Object.entries(body).forEach(([key, value]) => {
      if (value) fd.set(key, value);
    });
    return request<PurchaseQuote>(`/purchase-requests/${id}/quotes`, { method: 'POST', body: fd });
  },
  selectQuote: (id: string, quoteId: string, body: { reason?: string; lines?: PriceLine[] }) => api.post<PurchaseRequest>(`/purchase-requests/${id}/quotes/${quoteId}/select`, body),
  removeQuote: (id: string, quoteId: string, reason: string) => api.delete(`/purchase-requests/${id}/quotes/${quoteId}`, { body: { reason } }),
};

export const purchaseOrdersApi = {
  get: (id: string) => api.get<PurchaseOrder>(`/purchase-orders/${id}`),
  update: (id: string, body: { expectedDelivery?: string | null; lines?: PriceLine[] }) => api.patch<PurchaseOrder>(`/purchase-orders/${id}`, body),
  issue: (id: string) => api.post<PurchaseOrder>(`/purchase-orders/${id}/issue`),
  cancel: (id: string, reason: string) => api.post<PurchaseOrder>(`/purchase-orders/${id}/cancel`, { reason }),
  shortClose: (id: string, reason: string) => api.post<PurchaseOrder>(`/purchase-orders/${id}/short-close`, { reason }),
  pdf: (id: string) => download(`/purchase-orders/${id}/pdf`),
};

export const goodsReceiptsApi = {
  get: (id: string) => api.get<GoodsReceipt>(`/goods-receipts/${id}`),
  create: (body: ReceiptBody, key: string) => api.post<GoodsReceipt>('/goods-receipts', body, { headers: { 'Idempotency-Key': key } }),
  reverse: (id: string, reason: string) => api.post<GoodsReceipt>(`/goods-receipts/${id}/reverse`, { reason }),
};

export const vendorReturnsApi = {
  get: (id: string) => api.get<VendorReturn>(`/vendor-returns/${id}`),
  update: (id: string, body: ReturnUpdate) => api.patch<VendorReturn>(`/vendor-returns/${id}`, body),
  createStock: (body: { stockLocationId: string; itemModelId: string; vendorId?: string; quantity: number; reason: string; debitNoteRef?: string }) => api.post<VendorReturn>('/vendor-returns', body),
  createReceipt: (body: { goodsReceiptId: string; lines: { goodsReceiptLineId: string; quantity: number; reason: string }[]; debitNoteRef?: string }) =>
    api.post<VendorReturn>('/vendor-returns', body),
};
