import { api, type QueryParams } from './client';
import { arr, bool, num, rec, refOf, str, text, toPage, type Rec, type RefLite } from './normalize';
import type { Page } from './types';

// Typed from SRS 5.2.2 (Requests, approvals, delegations) and the data dictionary (4.3). Rows are read defensively.

export const REQUEST_KINDS = ['NEW_ITEM', 'REPLACEMENT', 'RETURN', 'FAULT', 'CONSUMABLE', 'LICENSE', 'LOAN', 'TRANSFER'] as const;
export const REQUEST_STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'IN_FULFILMENT', 'COMPLETED', 'CANCELLED'] as const;
export const APPROVAL_SUBJECTS = ['REQUEST', 'PURCHASE', 'DISPOSAL', 'STOCK_ADJUSTMENT', 'WRITE_OFF', 'LICENSE_RENEWAL', 'PO_SHORT_CLOSE'] as const;
export type ApprovalSubject = (typeof APPROVAL_SUBJECTS)[number];

export interface RequestRow {
  id: string;
  number: number;
  kind: string;
  status: string;
  typeName: string;
  requester: RefLite | null;
  beneficiary: RefLite | null;
  /** TRANSFER only: the receiving location. */
  toLocation: RefLite | null;
  reason: string;
  urgent: boolean;
  urgentReason: string | null;
  estimatedValue: number | null;
  createdAt: string | null;
  submittedAt: string | null;
  currentApprover: RefLite | null;
  summary: string;
  lineCount: number;
}

export interface RequestLine {
  id: string;
  label: string;
  targetKind: 'item' | 'license' | 'asset' | 'other';
  itemModelId: string | null;
  assetId: string | null;
  softwareLicenseId: string | null;
  quantity: number;
  fulfilledQuantity: number;
  estimatedUnitCost: number | null;
  note: string | null;
  /** An asset is held for this line (FR-REQ-028). */
  reserved: boolean;
  assetTag: string | null;
  /** A fulfiller cancelled this line and gave a note. */
  cancelled: boolean;
  cancelNote: string | null;
  /** False when a category limit means the viewer's role cannot hand this line over. */
  canHandle: boolean;
  /** The role code that manages the category of the line, when a limit applies. */
  managedBy: string | null;
  /** The display name of that role. */
  managedByName: string | null;
  /** The item is a consumable: it is issued from stock, never as a tagged asset. */
  consumable: boolean;
}

export interface ApprovalStep {
  id: string;
  stepOrder: number;
  status: string;
  approver: RefLite | null;
  decidedBy: RefLite | null;
  delegate: RefLite | null;
  decidedAt: string | null;
  comment: string | null;
  skipReason: string | null;
  isOverride: boolean;
  isExecutiveDecision: boolean;
  activatedAt: string | null;
}

export interface RequestComment {
  id: string;
  author: RefLite | null;
  body: string;
  createdAt: string | null;
}

export interface OverrideInfo {
  by: RefLite | null;
  at: string | null;
  reason: string;
}

export interface RequestDetail extends RequestRow {
  lines: RequestLine[];
  approvals: ApprovalStep[];
  comments: RequestComment[];
  override: OverrideInfo | null;
  rejectionReason: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  decidedAt: string | null;
  /** Id of the step that is waiting now (target of Approve and Override), when the API says so. */
  currentApprovalId: string | null;
  assetId: string | null;
  /** The questions of the request type with the answers given. */
  formAnswers: { field: FormField; value: unknown }[];
}

export interface FormField {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'boolean';
  options: string[];
  required: boolean;
}

export interface RequestTypeLite {
  id: string;
  code: string;
  name: string;
  kind: string;
  allowUrgent: boolean;
  description: string | null;
  /** The extra questions of the type (Settings > Request types). */
  formSchema: FormField[];
}

const FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'boolean'];
export function formFieldsOf(value: unknown): FormField[] {
  return arr(value).flatMap((raw) => {
    const f = rec(raw);
    const type = text(f.type, 'text');
    if (!f.key || !FIELD_TYPES.includes(type)) return [];
    return [{ key: text(f.key), label: text(f.label, text(f.key)), type: type as FormField['type'], options: arr(f.options).map((o) => text(o)), required: bool(f.required) }];
  });
}

/** One answer as a short sentence part for review and detail screens. */
export function answerText(field: FormField, value: unknown): string {
  if (value === undefined || value === null || value === '') return '-';
  if (field.type === 'boolean') return value === true ? 'Yes' : 'No';
  return String(value);
}

function lineOf(r: Rec): RequestLine {
  const model = rec(r.itemModel);
  const lic = rec(r.softwareLicense);
  const asset = rec(r.asset);
  const itemModelId = str(r.itemModelId ?? model.id);
  const softwareLicenseId = str(r.softwareLicenseId ?? lic.id);
  const assetId = str(r.assetId ?? asset.id);
  const modelName = [str(model.manufacturer), str(model.name)].filter(Boolean).join(' ');
  const label = str(r.label) ?? str(r.itemName) ?? (modelName || str(lic.product) || str(lic.name) || str(asset.tag) || str(r.note)) ?? 'Item';
  return {
    id: text(r.id),
    label,
    targetKind: itemModelId ? 'item' : softwareLicenseId ? 'license' : assetId ? 'asset' : 'other',
    itemModelId,
    assetId,
    softwareLicenseId,
    quantity: num(r.quantity, 1),
    fulfilledQuantity: num(r.fulfilledQuantity),
    estimatedUnitCost: r.estimatedUnitCost === undefined || r.estimatedUnitCost === null ? null : num(r.estimatedUnitCost),
    note: str(r.note),
    reserved: r.reserved === true,
    assetTag: str(asset.tag),
    cancelled: r.cancelled === true,
    cancelNote: str(r.cancelNote),
    canHandle: r.canHandle !== false,
    managedBy: str(r.managedBy),
    managedByName: str(r.managedByName),
    consumable: r.consumable === true,
  };
}

function stepOf(r: Rec): ApprovalStep {
  const approver = refOf(r, 'approver');
  const decidedBy = refOf(r, 'decidedBy');
  const delegation = rec(r.delegation);
  const delegate = refOf(delegation, 'delegate') ?? (decidedBy && approver && decidedBy.id !== approver.id ? decidedBy : null);
  return {
    id: text(r.id),
    stepOrder: num(r.stepOrder, 1),
    status: text(r.status, 'PENDING'),
    approver,
    decidedBy,
    delegate,
    decidedAt: str(r.decidedAt),
    comment: str(r.comment),
    skipReason: str(r.skipReason),
    isOverride: bool(r.isOverride),
    isExecutiveDecision: bool(r.isExecutiveDecision),
    activatedAt: str(r.activatedAt),
  };
}

export function requestRowOf(r: Rec): RequestRow {
  const lines = arr(r.lines ?? r.requestLines ?? r.requestLinesByRequest).map(lineOf);
  const type = rec(r.requestType);
  const approvals = arr(r.approvals).map(stepOf);
  const pending = approvals.find((a) => a.status === 'PENDING' || a.status === 'ESCALATED');
  const summary = str(r.summary) ?? (lines.length ? lines.map((l) => (l.quantity > 1 ? `${l.quantity} x ${l.label}` : l.label)).join(', ') : '');
  return {
    id: text(r.id),
    number: num(r.number),
    kind: text(r.kind ?? type.kind, 'NEW_ITEM'),
    status: text(r.status, 'DRAFT'),
    typeName: text(r.typeName ?? type.name ?? r.requestTypeName, ''),
    requester: refOf(r, 'requester'),
    beneficiary: refOf(r, 'beneficiary'),
    toLocation: refOf(r, 'toLocation'),
    reason: text(r.reason),
    urgent: bool(r.urgent),
    urgentReason: str(r.urgentReason),
    estimatedValue: r.estimatedValue === undefined || r.estimatedValue === null ? null : num(r.estimatedValue),
    createdAt: str(r.createdAt),
    submittedAt: str(r.submittedAt),
    currentApprover: refOf(r, 'currentApprover') ?? pending?.approver ?? null,
    summary,
    lineCount: lines.length || num(r.lineCount),
  };
}

export function requestDetailOf(r: Rec): RequestDetail {
  const base = requestRowOf(r);
  const approvals = arr(r.approvals)
    .map(stepOf)
    .sort((a, b) => a.stepOrder - b.stepOrder);
  const overriddenBy = refOf(r, 'overriddenBy');
  const overrideReason = str(r.overrideReason);
  const overriddenAt = str(r.overriddenAt);
  const overrideRow = approvals.find((a) => a.isOverride);
  const live = approvals.find((a) => a.status === 'PENDING' || a.status === 'ESCALATED');
  return {
    ...base,
    lines: arr(r.lines ?? r.requestLines ?? r.requestLinesByRequest).map(lineOf),
    approvals,
    comments: arr(r.comments ?? r.commentsByRequest).map(commentOf),
    override: overriddenBy || overrideReason || overriddenAt ? { by: overriddenBy ?? overrideRow?.decidedBy ?? null, at: overriddenAt, reason: overrideReason ?? overrideRow?.comment ?? '' } : null,
    rejectionReason: str(r.rejectionReason),
    cancelReason: str(r.cancelReason),
    cancelledAt: str(r.cancelledAt),
    completedAt: str(r.completedAt),
    decidedAt: str(r.decidedAt),
    currentApprovalId: str(r.currentApprovalId) ?? live?.id ?? null,
    assetId: str(r.assetId),
    formAnswers: formFieldsOf(rec(r.requestType).formSchema).map((field) => ({ field, value: rec(r.formData)[field.key] })),
  };
}

function commentOf(r: Rec): RequestComment {
  return { id: text(r.id), author: refOf(r, 'author'), body: text(r.body), createdAt: str(r.createdAt) };
}

export interface NewRequestBody {
  requestTypeId: string;
  reason: string;
  urgent: boolean;
  urgentReason?: string;
  requesterId?: string;
  beneficiaryId?: string;
  toLocationId?: string;
  lines: { itemModelId?: string; softwareLicenseId?: string; assetId?: string; quantity: number; note?: string }[];
  formData: Record<string, unknown>;
  submit: boolean;
}

export interface FulfilLineBody {
  lineId: string;
  assetId?: string;
  softwareLicenseId?: string;
  stockLocationId?: string;
  quantity: number;
}

export interface LicenseChoice {
  id: string;
  name: string;
  vendor: string | null;
  licenseType: string;
  hasFreeSeats: boolean;
}

export interface HeldThings {
  assets: { id: string; tag: string; model: string }[];
  seats: { licenseId: string; product: string }[];
}

export const requestsApi = {
  list: async (query: QueryParams): Promise<Page<RequestRow>> => toPage(await api.get<unknown>('/requests', query), requestRowOf),
  get: async (id: string): Promise<RequestDetail> => requestDetailOf(rec(await api.get<unknown>(`/requests/${id}`))),
  create: (body: NewRequestBody) => api.post<Rec>('/requests', body).then((r) => requestRowOf(rec(r))),
  submit: (id: string) => api.post<Rec>(`/requests/${id}/submit`),
  cancel: (id: string, reason?: string) => api.post<Rec>(`/requests/${id}/cancel`, reason ? { reason } : {}),
  cancelLine: (id: string, lineId: string, note: string) => api.post<Rec>(`/requests/${id}/lines/${lineId}/cancel`, { note }),
  reserve: (id: string, lineId: string, assetId: string) => api.post<Rec>(`/requests/${id}/lines/${lineId}/reserve`, { assetId }),
  release: (id: string, lineId: string) => api.delete<Rec>(`/requests/${id}/lines/${lineId}/reserve`),
  fulfil: (id: string, body: { lines: FulfilLineBody[]; urgentBeforeApproval?: boolean }) => api.post<Rec>(`/requests/${id}/fulfil`, body),
  lineCost: (id: string, lineId: string, body: { estimatedUnitCost: string; reason: string }) => api.patch<Rec>(`/requests/${id}/lines/${lineId}/cost`, body),
  comments: async (id: string): Promise<RequestComment[]> => toPage(await api.get<unknown>(`/requests/${id}/comments`), commentOf).items,
  addComment: (id: string, body: string) => api.post<Rec>(`/requests/${id}/comments`, { body }),
  /** Licenses a requester can ask for (no cost, open to every requester). */
  licenseCatalogue: async (q: string): Promise<Page<LicenseChoice>> =>
    toPage(await api.get<unknown>('/licenses/catalogue', { q, page: 1, pageSize: 25 }), (r) => ({
      id: text(r.id),
      name: text(r.name),
      vendor: str(r.vendor),
      licenseType: text(r.licenseType, 'PER_SEAT'),
      hasFreeSeats: r.hasFreeSeats === undefined ? true : bool(r.hasFreeSeats),
    })),
  /** What a person holds now: the assets and license seats a RETURN, TRANSFER, FAULT or REPLACEMENT request can name. */
  holdings: async (userId: string, self: boolean): Promise<HeldThings> => {
    if (self) {
      const r = rec(await api.get<unknown>('/my/items'));
      return {
        assets: arr(r.hardware).map((h) => ({ id: text(h.assetId), tag: text(h.tag), model: [str(h.manufacturer), str(h.model)].filter(Boolean).join(' ') })),
        seats: arr(r.licenseSeats).map((x) => ({ licenseId: text(x.licenseId), product: text(x.product) })),
      };
    }
    const r = rec(await api.get<unknown>(`/employees/${userId}/holdings`));
    return {
      assets: arr(r.assets).map((h) => ({ id: text(h.assetId), tag: text(h.tag), model: text(h.itemModel) })),
      seats: arr(r.seats).map((x) => ({ licenseId: text(x.licenseId), product: text(x.product) })),
    };
  },
  types: async (): Promise<RequestTypeLite[]> =>
    toPage(await api.get<unknown>('/request-types', { pageSize: 100, 'filter[active]': 'true' }), (r) => ({
      id: text(r.id),
      code: text(r.code),
      name: text(r.name),
      kind: text(r.kind, 'NEW_ITEM'),
      allowUrgent: r.allowUrgent === undefined ? true : bool(r.allowUrgent),
      description: str(r.description),
      formSchema: formFieldsOf(r.formSchema),
    })).items.filter((t) => t.code !== 'JOINER_KIT'),
};

// ---- approvals ----------------------------------------------------------------------------------------------------

export interface ApprovalRow {
  id: string;
  subjectType: ApprovalSubject;
  subjectId: string;
  /** Short text such as "REQ-000123" or "Adjustment 12". */
  subjectLabel: string;
  subjectSummary: string;
  requester: RefLite | null;
  stepOrder: number;
  stepCount: number | null;
  approver: RefLite | null;
  status: string;
  activatedAt: string | null;
  decidedAt: string | null;
  decidedBy: RefLite | null;
  amount: number | null;
  escalated: boolean;
  delegatedToMe: boolean;
  comment: string | null;
  /** Where the subject opens, when the SPA has a screen for it. */
  href: string | null;
}

function subjectHref(type: string, id: string): string | null {
  if (!id) return null;
  if (type === 'PURCHASE') return `/purchases/requests/${id}`;
  if (type === 'PO_SHORT_CLOSE') return `/purchases/orders/${id}`;
  if (type === 'DISPOSAL' || type === 'WRITE_OFF') return `/disposals/${id}`;
  if (type === 'REQUEST') return `/requests/${id}`;
  if (type === 'STOCK_ADJUSTMENT') return '/stock/adjustments';
  return null;
}

export function approvalRowOf(r: Rec): ApprovalRow {
  const subject = rec(r.subject);
  const type = text(r.subjectType ?? subject.type, 'REQUEST') as ApprovalSubject;
  const subjectId = text(r.subjectId ?? subject.id);
  const number = r.subjectNumber ?? subject.number ?? r.requestNumber;
  const label = str(r.subjectLabel) ?? str(subject.label) ?? (number !== undefined && number !== null ? `${type === 'REQUEST' ? 'Request' : 'No.'} ${number}` : type.replace(/_/g, ' ').toLowerCase());
  return {
    id: text(r.id),
    subjectType: type,
    subjectId,
    subjectLabel: label,
    subjectSummary: text(str(r.subjectSummary) ?? str(subject.summary) ?? str(subject.title) ?? str(subject.reason), ''),
    requester: refOf(r, 'requester') ?? refOf(subject, 'requester'),
    stepOrder: num(r.stepOrder, 1),
    stepCount: r.stepCount === undefined ? null : num(r.stepCount),
    approver: refOf(r, 'approver'),
    status: text(r.status, 'PENDING'),
    activatedAt: str(r.activatedAt ?? r.createdAt),
    decidedAt: str(r.decidedAt),
    decidedBy: refOf(r, 'decidedBy'),
    amount: r.amountSnapshot === undefined || r.amountSnapshot === null ? (r.amount === undefined || r.amount === null ? null : num(r.amount)) : num(r.amountSnapshot),
    escalated: text(r.status) === 'ESCALATED' || bool(r.escalated),
    delegatedToMe: bool(r.delegatedToMe),
    comment: str(r.comment),
    href: str(r.href) ?? subjectHref(type, subjectId),
  };
}

export interface OverrideResult {
  status: string;
  skippedSteps: unknown[];
}

export const approvalsApi = {
  list: async (query: QueryParams): Promise<Page<ApprovalRow>> => toPage(await api.get<unknown>('/approvals', query), approvalRowOf),
  get: async (id: string) => approvalRowOf(rec(await api.get<unknown>(`/approvals/${id}`))),
  approve: (id: string, comment?: string) => api.post<Rec>(`/approvals/${id}/approve`, comment ? { comment } : {}),
  reject: (id: string, comment: string) => api.post<Rec>(`/approvals/${id}/reject`, { comment }),
  delegate: (id: string, body: { delegateId: string; endsAt?: string }) => api.post<Rec>(`/approvals/${id}/delegate`, body),
  override: async (id: string, reason: string): Promise<OverrideResult> => {
    const r = rec(await api.post<unknown>(`/approvals/${id}/override`, { reason }));
    return { status: text(r.status, 'APPROVED'), skippedSteps: Array.isArray(r.skippedSteps) ? r.skippedSteps : [] };
  },
};

// ---- delegations --------------------------------------------------------------------------------------------------

export interface Delegation {
  id: string;
  delegator: RefLite | null;
  delegate: RefLite | null;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  revokedAt: string | null;
  active: boolean;
}

function delegationOf(r: Rec): Delegation {
  const startsAt = text(r.startsAt);
  const endsAt = text(r.endsAt);
  const revokedAt = str(r.revokedAt);
  const now = Date.now();
  return {
    id: text(r.id),
    delegator: refOf(r, 'delegator'),
    delegate: refOf(r, 'delegate'),
    startsAt,
    endsAt,
    reason: str(r.reason),
    revokedAt,
    active: r.active === undefined ? !revokedAt && Date.parse(startsAt) <= now && Date.parse(endsAt) >= now : bool(r.active),
  };
}

export const delegationsApi = {
  list: async (query: QueryParams): Promise<Page<Delegation>> => toPage(await api.get<unknown>('/delegations', query), delegationOf),
  create: (body: { delegatorId?: string; delegateId: string; startsAt: string; endsAt: string; reason?: string }) => api.post<Rec>('/delegations', body),
  revoke: (id: string) => api.delete(`/delegations/${id}`),
};

// ---- waiting for me -----------------------------------------------------------------------------------------------

export interface WaitingItem {
  id: string;
  label: string;
  detail: string | null;
  href: string | null;
  /** Working days it has waited; null for a deadline such as a contract end date. */
  ageDays: number | null;
  /** Older than the escalation threshold (or past its deadline): highlight it. */
  overdue: boolean;
  escalated: boolean;
}
export interface WaitingGroup {
  key: string;
  title: string;
  items: WaitingItem[];
  /** Items the API counted for this source (may exceed the items listed). */
  count: number;
}
export interface Waiting {
  groups: WaitingGroup[];
  total: number;
  overdueCount: number;
  escalationDays: number;
  overdueApprovals: number;
  showBanner: boolean;
}

export const WAITING_TITLES: Record<string, string> = {
  approvals: 'Approvals to decide',
  fulfilments: 'Requests to fulfil',
  acknowledgements: 'Items to acknowledge',
  clearances: 'Clearances to sign',
  reservationOffers: 'Loan offers',
  reclaimNotices: 'Seat reclaim notices',
  vendorReturns: 'Vendor returns',
  contractsEnding: 'Contracts ending',
  lossReviews: 'Loss reviews',
};

export interface WaitingBanner {
  showBanner: boolean;
  escalationDays: number;
  reminderDays: number;
  overdueApprovals: number;
  escalatedApprovals: number;
}

export const waitingApi = {
  banner: () => api.get<WaitingBanner>('/me/waiting/banner'),
  get: async (): Promise<Waiting> => {
    const raw = rec(await api.get<unknown>('/me/waiting'));
    const counts = rec(raw.counts);
    const groups = Object.keys(WAITING_TITLES).map((key) => {
      const items = arr(raw[key]).map((r) => ({
        id: text(r.id ?? r.subjectId ?? r.link),
        label: text(r.label ?? r.title ?? r.summary ?? r.name ?? r.number, WAITING_TITLES[key]),
        detail: str(r.detail ?? r.description ?? r.requester),
        href: str(r.href ?? r.link ?? r.url),
        ageDays: r.ageDays === undefined || r.ageDays === null ? null : num(r.ageDays),
        overdue: bool(r.overdue ?? r.flagged ?? r.escalated),
        escalated: bool(r.escalated),
      }));
      return { key, title: WAITING_TITLES[key], items, count: counts[key] === undefined ? items.length : num(counts[key]) };
    });
    return {
      groups,
      total: raw.total === undefined ? groups.reduce((n, g) => n + g.count, 0) : num(raw.total),
      overdueCount: raw.overdueCount === undefined ? groups.reduce((n, g) => n + g.items.filter((i) => i.overdue).length, 0) : num(raw.overdueCount),
      escalationDays: num(raw.escalationDays, 4),
      overdueApprovals: raw.overdueApprovals === undefined ? 0 : num(raw.overdueApprovals),
      showBanner: raw.showBanner !== false,
    };
  },
};
