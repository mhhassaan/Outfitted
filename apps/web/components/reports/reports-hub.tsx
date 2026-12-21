'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, FileText, Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, EmptyState, ErrorState, Input, PageHeader, Skeleton } from '@/components/ui';
import { reportCatalogueOptions } from '@/lib/api/reports';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { REPORT_DESCRIPTIONS, reportAreaIcon } from './catalogue';

export function ReportsHub() {
  const { me } = useSession();
  const catalogue = useQuery(reportCatalogueOptions(me?.user.id));
  const [search, setSearch] = useState('');
  const [area, setArea] = useState('');
  const reports = catalogue.data ?? [];
  const areas = [...new Set(reports.map((report) => report.area))];
  const term = search.trim().toLowerCase();
  const matches = reports.filter((report) => {
    const words = `${report.title} ${report.area} ${REPORT_DESCRIPTIONS[report.id] ?? ''}`.toLowerCase();
    return (!area || report.area === area) && (!term || words.includes(term));
  });

  return (
    <>
      <PageHeader title="Reports" description="Browse reports by area to view results, save filters, and export data." />
      {catalogue.isPending ? (
        <div role="status" className="space-y-4">
          <span className="sr-only">Loading reports</span>
          <Skeleton className="h-9 w-full sm:max-w-sm" />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-28" />
            ))}
          </div>
        </div>
      ) : catalogue.isError ? (
        <Card>
          <ErrorState title="Could not load reports" error={catalogue.error} onRetry={() => void catalogue.refetch()} />
        </Card>
      ) : !reports.length ? (
        <Card>
          <EmptyState title="No reports available" description="Your current permissions don’t grant access to any reports." />
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="space-y-3 rounded-card border border-border bg-surface px-4 py-3">
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-fg-muted" aria-hidden />
              <Input type="search" aria-label="Search reports" placeholder="Search reports…" className="pl-8" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
            <div role="group" aria-label="Report areas" className="flex flex-wrap gap-1.5">
              {['', ...areas].map((name) => (
                <Button key={name} size="sm" variant="ghost" aria-pressed={area === name} onClick={() => setArea(name)} className="aria-pressed:bg-accent-soft aria-pressed:text-fg">
                  {name || 'All reports'}
                </Button>
              ))}
            </div>
          </div>
          <p role="status" className="sr-only">
            {matches.length} reports found
          </p>
          {matches.length ? (
            areas.map((name) => {
              const entries = matches.filter((report) => report.area === name);
              if (!entries.length) return null;
              const Icon = reportAreaIcon(name);
              return (
                <section key={name} aria-label={name}>
                  <h2 className="mb-2.5 flex items-center gap-2 text-base font-semibold">
                    <Icon className="size-4 text-fg-muted" aria-hidden />
                    {name}
                  </h2>
                  <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {entries.map((report) => (
                      <li key={report.id}>
                        <Link
                          href={`/reports/${report.id}`}
                          className={cn('group flex h-full min-h-25 gap-3 rounded-card border border-border bg-surface p-4 hover:border-border-strong hover:bg-surface-2')}
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-soft text-fg" aria-hidden>
                            <FileText className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm font-semibold">{report.title}</h3>
                            {REPORT_DESCRIPTIONS[report.id] && <p className="mt-1 text-[13px] leading-snug text-fg-muted">{REPORT_DESCRIPTIONS[report.id]}</p>}
                          </div>
                          <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-fg-subtle group-hover:text-fg" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          ) : (
            <Card>
              <EmptyState
                title="No matching reports"
                description="Try another search or report area."
                action={
                  <Button
                    onClick={() => {
                      setSearch('');
                      setArea('');
                    }}
                  >
                    Clear search and area
                  </Button>
                }
              />
            </Card>
          )}
        </div>
      )}
    </>
  );
}
