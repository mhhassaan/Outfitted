import type { NewRequestBody } from '@/lib/api/requests';

/** What a line of each request kind points at (mirrors KIND_LINE_TARGETS of the API, apps/api/src/requests/request-rules.ts). */
export type LineTarget = 'item' | 'license' | 'asset';

export const KIND_TARGETS: Record<string, readonly LineTarget[]> = {
  NEW_ITEM: ['item'],
  REPLACEMENT: ['asset', 'item'],
  RETURN: ['asset', 'license'],
  FAULT: ['asset'],
  CONSUMABLE: ['item'],
  LICENSE: ['license'],
  LOAN: ['item'],
  TRANSFER: ['asset'],
};

export const KIND_HELP: Record<string, string> = {
  NEW_ITEM: 'Ask for equipment from the catalogue.',
  REPLACEMENT: 'Replace something you hold, or ask for a new model.',
  RETURN: 'Hand back equipment or a software seat you no longer need.',
  FAULT: 'Report something you hold that is broken.',
  CONSUMABLE: 'Ask for consumables such as paper, pens or cables.',
  LICENSE: 'Ask for a software license seat.',
  LOAN: 'Borrow a pool device for a few days.',
  TRANSFER: 'Hand something you hold over to a colleague.',
};

export const TARGET_LABEL: Record<LineTarget, string> = { item: 'Catalogue item', license: 'Software license', asset: 'Something I hold' };

export const MAX_LINES = 50;
export const MAX_QUANTITY = 1000;

export interface DraftLine {
  /** Local key only. */
  key: string;
  target: LineTarget;
  /** Id of the item model, license or asset. */
  refId: string;
  label: string;
  detail?: string;
  quantity: number;
  /** A license line that is a held seat (RETURN) or an asset line: the quantity is always 1. */
}

export const hasQuantity = (l: Pick<DraftLine, 'target'>): boolean => l.target === 'item';

export function targetsOf(kind: string): readonly LineTarget[] {
  return KIND_TARGETS[kind] ?? ['item'];
}

/** True when a line of this target is still allowed after the kind changed. */
export function keepLines(lines: DraftLine[], kind: string): DraftLine[] {
  const ok = targetsOf(kind);
  return lines.filter((l) => ok.includes(l.target));
}

export function lineProblem(l: DraftLine): string | null {
  if (!l.refId) return 'Choose what this line is about';
  if (hasQuantity(l) && (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_QUANTITY)) return `Quantity is a whole number from 1 to ${MAX_QUANTITY}`;
  return null;
}

/** Problems of the lines step, as one message or null. */
export function linesProblem(lines: DraftLine[]): string | null {
  if (lines.length === 0) return 'Add at least one line';
  if (lines.length > MAX_LINES) return `A request has at most ${MAX_LINES} lines`;
  for (const l of lines) {
    const p = lineProblem(l);
    if (p) return `${l.label}: ${p}`;
  }
  const seen = new Set<string>();
  for (const l of lines.filter((x) => x.target !== 'item')) {
    if (seen.has(l.refId)) return `${l.label} is on the request twice`;
    seen.add(l.refId);
  }
  return null;
}

export function reasonProblem(reason: string, urgent: boolean, urgentReason: string): { reason?: string; urgentReason?: string } {
  const out: { reason?: string; urgentReason?: string } = {};
  const r = reason.trim();
  if (r.length < 10) out.reason = 'Give a reason of at least 10 characters';
  else if (r.length > 1000) out.reason = 'At most 1,000 characters';
  if (urgent && urgentReason.trim().length < 10) out.urgentReason = 'Say why it is urgent (at least 10 characters)';
  else if (urgent && urgentReason.length > 500) out.urgentReason = 'At most 500 characters';
  return out;
}

export function lineBody(l: DraftLine): NewRequestBody['lines'][number] {
  const base = { quantity: hasQuantity(l) ? l.quantity : 1 };
  return l.target === 'item' ? { itemModelId: l.refId, ...base } : l.target === 'license' ? { softwareLicenseId: l.refId, ...base } : { assetId: l.refId, ...base };
}

/** Maps `lines[2].itemModelId` of a 400 onto the index of the draft line. */
export function lineIndexOf(field: string): number | null {
  const m = /^lines\[(\d+)\]/.exec(field);
  return m ? Number(m[1]) : null;
}
