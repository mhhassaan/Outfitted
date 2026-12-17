'use client';

import { ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface TreeNode<T> {
  id: string;
  children: T[];
}

/** Keeps nodes that match and the ancestors of matches (children of a match stay). */
export function filterTree<T extends TreeNode<T>>(nodes: T[], match: (n: T) => boolean): T[] {
  const out: T[] = [];
  for (const n of nodes) {
    const kids = filterTree(n.children, match);
    if (match(n)) out.push({ ...n, children: n.children });
    else if (kids.length) out.push({ ...n, children: kids });
  }
  return out;
}

export function flatten<T extends TreeNode<T>>(nodes: T[], depth = 0, out: { node: T; depth: number }[] = []) {
  for (const n of nodes) {
    out.push({ node: n, depth });
    flatten(n.children, depth + 1, out);
  }
  return out;
}

/** Nested list with expand and collapse (aria-expanded on the toggle). `forceOpen` expands everything while searching. */
export function TreeList<T extends TreeNode<T>>({ nodes, render, openDepth = 1, forceOpen, label }: { nodes: T[]; render: (node: T, depth: number) => ReactNode; openDepth?: number; forceOpen?: boolean; label: string }) {
  const initial = useMemo(() => {
    const s = new Set<string>();
    for (const { node, depth } of flatten(nodes)) if (depth < openDepth && node.children.length) s.add(node.id);
    return s;
    // only on first data: later refetches keep the user's expansion
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes.length === 0]);
  const [open, setOpen] = useState<Set<string>>(initial);
  useEffect(() => setOpen(initial), [initial]);
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const all = useMemo(() => flatten(nodes).filter((x) => x.node.children.length).map((x) => x.node.id), [nodes]);

  const renderLevel = (list: T[], depth: number): ReactNode => (
    <ul className={cn(depth > 0 && 'border-l border-border ml-3')} role={depth === 0 ? 'list' : undefined} aria-label={depth === 0 ? label : undefined}>
      {list.map((n) => {
        const has = n.children.length > 0;
        const expanded = forceOpen || open.has(n.id);
        return (
          <li key={n.id}>
            <div className="group flex min-h-9 items-center gap-1 rounded-control pr-1 pl-1 hover:bg-surface-2">
              {has ? (
                <button
                  type="button"
                  onClick={() => toggle(n.id)}
                  aria-expanded={expanded}
                  aria-label={`${expanded ? 'Collapse' : 'Expand'} ${(n as unknown as { name?: string }).name ?? ''}`.trim()}
                  className="press flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle hover:text-fg"
                >
                  <ChevronRight className={cn('size-4 transition-transform duration-150 ease-[var(--ease-out)]', expanded && 'rotate-90')} aria-hidden />
                </button>
              ) : (
                <span className="size-6 shrink-0" aria-hidden />
              )}
              <div className="flex min-w-0 flex-1 items-center gap-2">{render(n, depth)}</div>
            </div>
            {has && expanded && renderLevel(n.children, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div>
      {all.length > 0 && !forceOpen && (
        <div className="mb-1 flex gap-3 text-xs">
          <button type="button" className="text-accent hover:underline" onClick={() => setOpen(new Set(all))}>
            Expand all
          </button>
          <button type="button" className="text-accent hover:underline" onClick={() => setOpen(new Set())}>
            Collapse all
          </button>
        </div>
      )}
      {renderLevel(nodes, 0)}
    </div>
  );
}
