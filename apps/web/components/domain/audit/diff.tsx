'use client';

import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

type Flat = Map<string, string>;

function flatten(v: unknown, prefix: string, out: Flat) {
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
    const entries = Object.entries(v as Record<string, unknown>);
    if (entries.length === 0 && prefix) out.set(prefix, '{}');
    for (const [k, x] of entries) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  } else if (v !== undefined) {
    out.set(prefix || '(value)', typeof v === 'string' ? v : JSON.stringify(v));
  }
}

export interface DiffLine {
  path: string;
  kind: 'added' | 'removed' | 'changed' | 'same';
  before?: string;
  after?: string;
}

/** Field by field comparison of two JSON snapshots, paths joined with dots. Pure, used by the viewer and its tests. */
export function diffJson(before: unknown, after: unknown): DiffLine[] {
  const a: Flat = new Map();
  const b: Flat = new Map();
  flatten(before ?? undefined, '', a);
  flatten(after ?? undefined, '', b);
  const paths = [...new Set([...a.keys(), ...b.keys()])];
  return paths.map((path) => {
    const x = a.get(path);
    const y = b.get(path);
    if (x === undefined) return { path, kind: 'added', after: y };
    if (y === undefined) return { path, kind: 'removed', before: x };
    return x === y ? { path, kind: 'same', before: x, after: y } : { path, kind: 'changed', before: x, after: y };
  });
}

const cell = 'px-2 py-1 align-top font-mono text-xs break-all whitespace-pre-wrap';

/** Before and after of an audit row (SCR-56, SCR-76): changed fields first, unchanged hidden until asked for, raw JSON on request. */
export function JsonDiff({ before, after }: { before: unknown; after: unknown }) {
  const [same, setSame] = useState(false);
  const [raw, setRaw] = useState(false);
  const lines = useMemo(() => diffJson(before, after), [before, after]);
  const changed = lines.filter((l) => l.kind !== 'same');
  const shown = same ? lines : changed;
  const none = before == null && after == null;
  if (none) return <p className="text-[13px] text-fg-subtle">No before or after data on this row.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="font-medium text-fg-muted">{changed.length === 0 ? 'Nothing changed' : `${changed.length} ${changed.length === 1 ? 'field' : 'fields'} changed`}</span>
        {lines.length > changed.length && (
          <button type="button" className="text-accent hover:underline" onClick={() => setSame((v) => !v)}>
            {same ? 'Hide unchanged' : `Show ${lines.length - changed.length} unchanged`}
          </button>
        )}
        <button type="button" className="text-accent hover:underline" onClick={() => setRaw((v) => !v)}>
          {raw ? 'Show fields' : 'Show raw JSON'}
        </button>
      </div>
      {raw ? (
        <div className="grid gap-2 md:grid-cols-2">
          {(
            [
              ['Before', before],
              ['After', after],
            ] as const
          ).map(([t, v]) => (
            <div key={t}>
              <p className="mb-1 text-xs font-medium text-fg-muted">{t}</p>
              <pre className="max-h-72 overflow-auto rounded-control border border-border bg-surface-2 p-2 font-mono text-xs">{v == null ? 'null' : JSON.stringify(v, null, 2)}</pre>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-control border border-border">
          <table className="w-full min-w-[28rem] border-collapse text-left">
            <thead className="bg-surface-2 text-xs text-fg-muted">
              <tr>
                <th className="w-1/4 px-2 py-1 font-medium">Field</th>
                <th className="w-[37.5%] px-2 py-1 font-medium">Before</th>
                <th className="w-[37.5%] px-2 py-1 font-medium">After</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l.path} className="border-t border-border">
                  <th scope="row" className={cn(cell, 'font-semibold text-fg-muted')}>
                    {l.path}
                  </th>
                  <td className={cn(cell, (l.kind === 'removed' || l.kind === 'changed') && 'bg-danger-bg text-danger-fg', l.kind === 'same' && 'text-fg-muted')}>
                    {l.before !== undefined ? (
                      <>
                        <span className="sr-only">Before: </span>
                        {l.before === '' ? '(empty)' : l.before}
                      </>
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </td>
                  <td className={cn(cell, (l.kind === 'added' || l.kind === 'changed') && 'bg-success-bg text-success-fg', l.kind === 'same' && 'text-fg-muted')}>
                    {l.after !== undefined ? (
                      <>
                        <span className="sr-only">After: </span>
                        {l.after === '' ? '(empty)' : l.after}
                      </>
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-2 py-2 text-xs text-fg-subtle">
                    No differences.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
