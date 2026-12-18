'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Download } from 'lucide-react';
import Link from 'next/link';
import { Suspense, useMemo, useState } from 'react';
import { SearchFilter } from '@/components/data-table';
import { SelectFilter, useDepartments, usePostExport } from '@/components/domain/people/shared';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { employeesApi, type OrgTree, type TreeNodeFlat } from '@/lib/api/people';
import { useListParams } from '@/lib/hooks/use-url-state';
import { cn, plural } from '@/lib/utils';

interface N extends TreeNodeFlat {
  children: N[];
}

function build(t: OrgTree) {
  const byId = new Map<string, N>(t.nodes.map((n) => [n.userId, { ...n, children: [] }]));
  const roots: N[] = [];
  for (const n of byId.values()) {
    const p = n.managerId ? byId.get(n.managerId) : undefined;
    if (p) p.children.push(n);
    else roots.push(n);
  }
  const sort = (a: N[]) => {
    a.sort((x, y) => x.name.localeCompare(y.name));
    a.forEach((c) => sort(c.children));
  };
  sort(roots);
  return roots;
}

const count = (n: N): number => 1 + n.children.reduce((s, c) => s + count(c), 0);

function Node({ n, depth, flags, openAll }: { n: N; depth: number; flags: Map<string, string>; openAll: boolean }) {
  const [open, setOpen] = useState(openAll || depth < 1);
  const flag = flags.get(n.userId);
  const has = n.children.length > 0;
  return (
    <li role="treeitem" aria-selected={false} aria-expanded={has ? open : undefined} aria-level={depth + 1}>
      <div className={cn('flex min-h-8 items-center gap-1.5 rounded-control py-0.5 pr-2 hover:bg-surface-2', flag && 'bg-warning-bg/50')}>
        {has ? (
          <button
            type="button"
            aria-label={`${open ? 'Collapse' : 'Expand'} ${n.name}`}
            onClick={() => setOpen((o) => !o)}
            className="press flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle hover:text-fg"
          >
            <ChevronRight className={cn('size-3.5 transition-transform duration-150', open && 'rotate-90')} aria-hidden />
          </button>
        ) : (
          <span className="size-6 shrink-0" />
        )}
        <Link href={`/employees/${n.userId}`} className="min-w-0 truncate text-[13px] font-medium hover:text-accent hover:underline">
          {n.name}
        </Link>
        <span className="shrink-0 font-mono text-xs text-fg-subtle">{n.employeeCode}</span>
        {n.status !== 'ACTIVE' && <Badge tone="warning">Notice</Badge>}
        {has && <span className="shrink-0 text-xs text-fg-muted tnum">{plural(count(n) - 1, 'report')}</span>}
        {flag && (
          <Badge tone="warning" icon={<AlertTriangle className="size-3" aria-hidden />}>
            {flag}
          </Badge>
        )}
      </div>
      {has && open && (
        <ul role="group" className="ml-3 border-l border-border pl-2">
          {n.children.map((c) => (
            <Node key={c.userId} n={c} depth={depth + 1} flags={flags} openAll={openAll} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Screen() {
  const list = useListParams();
  const depts = useDepartments();
  const dept = list.params.filters.departmentId?.[0];
  const q = list.params.q;
  const query = useQuery({
    queryKey: ['employees', 'tree', dept, q],
    queryFn: () => employeesApi.tree({ departmentId: dept, q: q || undefined }),
    placeholderData: keepPreviousData,
  });
  const exp = usePostExport('/employees/tree/export', () => ({ departmentId: dept, q: q || undefined }), 'org-tree.csv');
  const t = query.data;
  const roots = useMemo(() => (t ? build(t) : []), [t]);
  const names = useMemo(() => new Map((t?.nodes ?? []).map((n) => [n.userId, n.name])), [t]);
  const flags = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of t?.orphans ?? []) if (o.reason !== 'NO_MANAGER') m.set(o.userId, o.reason === 'MANAGER_INACTIVE' ? 'Manager inactive' : 'Manager missing');
    for (const c of t?.cycles ?? []) for (const id of c) m.set(id, 'In a cycle');
    return m;
  }, [t]);
  const noManager = (t?.orphans ?? []).filter((o) => o.reason === 'NO_MANAGER');
  const attention = (t?.cycles.length ?? 0) + (t?.orphans.filter((o) => o.reason !== 'NO_MANAGER').length ?? 0);

  return (
    <>
      <PageHeader
        title="Org tree"
        breadcrumbs={[{ label: 'Employees', href: '/employees' }, { label: 'Org tree' }]}
        description="Reporting lines from each person's manager. Problems are highlighted."
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchFilter list={list} placeholder="Search name or code" />
        <SelectFilter list={list} name="departmentId" label="Department" options={depts.options} />
        <Button className="ml-auto" onClick={() => void exp.run()} loading={exp.busy} leftIcon={<Download className="size-3.5" aria-hidden />}>
          Export CSV
        </Button>
      </div>
      {query.isError && !t ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
          <Card>
            <CardHeader>
              <CardTitle>Reporting lines</CardTitle>
              {t && <span className="text-xs text-fg-muted tnum">{plural(t.nodes.length, 'person', 'people')}</span>}
            </CardHeader>
            <CardBody>
              {!t ? (
                <Skeleton className="h-64 w-full" />
              ) : roots.length === 0 ? (
                <EmptyState title="Nobody matches" description="Try another search or department." />
              ) : (
                <ul role="tree" aria-label="Organisation tree" className="flex flex-col gap-0.5">
                  {roots.map((r) => (
                    <Node key={r.userId + String(!!q || !!dept)} n={r} depth={0} flags={flags} openAll={!!q || !!dept} />
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Needs attention</CardTitle>
                <Badge tone={attention ? 'warning' : 'success'}>{attention}</Badge>
              </CardHeader>
              <CardBody className="flex flex-col gap-3 text-[13px]">
                {t && attention === 0 && <p className="text-fg-muted">No cycles and nobody reports to an inactive manager.</p>}
                {(t?.cycles ?? []).map((c, i) => (
                  <div key={i} className="rounded-control border border-danger-border bg-danger-bg p-2 text-danger-fg">
                    <p className="font-medium">Reporting cycle</p>
                    <p>
                      {c.map((id) => names.get(id) ?? id).join(' → ')} → {names.get(c[0]) ?? c[0]}
                    </p>
                  </div>
                ))}
                {(t?.orphans ?? [])
                  .filter((o) => o.reason !== 'NO_MANAGER')
                  .map((o) => (
                    <p key={o.userId}>
                      <Link className="font-medium hover:underline" href={`/employees/${o.userId}`}>
                        {o.name}
                      </Link>
                      : {o.reason === 'MANAGER_INACTIVE' ? 'manager is inactive' : 'manager is missing'}
                    </p>
                  ))}
                {noManager.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-fg-muted">No manager ({noManager.length})</p>
                    <ul className="mt-1 list-disc pl-5">
                      {noManager.slice(0, 10).map((o) => (
                        <li key={o.userId}>
                          <Link className="hover:underline" href={`/employees/${o.userId}`}>
                            {o.name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

export default function OrgTreePage() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
