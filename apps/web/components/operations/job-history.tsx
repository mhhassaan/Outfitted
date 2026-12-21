'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { DataTable, type Column } from '@/components/data-table';
import { Button, DateText, Dialog, Field, Input, Select, StatusBadge } from '@/components/ui';
import { JOB_RUN_STATUSES, operationsApi, type JobRun, type ScheduledJob } from '@/lib/api/operations';
import { formatNumber, TIME_ZONE } from '@/lib/format';
import { useListParams } from '@/lib/hooks/use-url-state';
import { sentenceCase } from '@/lib/utils';

export function JobHistory({ jobs }: { jobs: ScheduledJob[] }) {
  const list = useListParams();
  const [selected, setSelected] = useState<JobRun | null>(null);
  const { filters } = list.params;
  const from = filters.from?.[0] ?? '';
  const to = filters.to?.[0] ?? '';
  const query = useQuery({
    queryKey: ['operations', 'runs', list.params],
    queryFn: ({ signal }) => operationsApi.runs(list.params, signal),
  });
  const columns: Column<JobRun>[] = [
    {
      key: 'jobName',
      header: 'Job',
      cell: (run) => (
        <Button
          variant="link"
          size="sm"
          className="h-auto justify-start px-0 text-left whitespace-normal"
          aria-label={`View ${run.jobName} run started ${new Date(run.startedAt).toISOString()}`}
          onClick={() => setSelected(run)}
        >
          {run.jobName}
        </Button>
      ),
    },
    { key: 'status', header: 'Result', cell: (run) => <StatusBadge value={run.status} /> },
    { key: 'startedAt', header: 'Started', cell: (run) => <DateText value={run.startedAt} withTime /> },
    { key: 'itemsProcessed', header: 'Processed', align: 'right', cell: (run) => formatNumber(run.itemsProcessed) },
    { key: 'triggeredBy', header: 'Trigger', cell: (run) => (run.triggeredBy === 'SCHEDULE' ? 'Scheduled' : 'Manual') },
  ];

  return (
    <section aria-label="Job run history" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Recent runs</h2>
        <p className="text-xs text-fg-muted">Times shown in {TIME_ZONE}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
        <Field label="Job">
          {({ id }) => (
            <Select
              id={id}
              value={filters.name?.[0] ?? 'all'}
              onValueChange={(value) => list.setFilter('name', value === 'all' ? null : value)}
              options={[{ value: 'all', label: 'All jobs' }, ...jobs.map((job) => ({ value: job.name, label: job.name }))]}
            />
          )}
        </Field>
        <Field label="Result">
          {({ id }) => (
            <Select
              id={id}
              value={filters.status?.[0] ?? 'all'}
              onValueChange={(value) => list.setFilter('status', value === 'all' ? null : value)}
              options={[{ value: 'all', label: 'All results' }, ...JOB_RUN_STATUSES.map((status) => ({ value: status, label: sentenceCase(status) }))]}
            />
          )}
        </Field>
        <Field label="From">{({ id }) => <Input id={id} className="min-w-0" type="date" value={from} max={to || undefined} onChange={(e) => list.setFilter('from', e.target.value)} />}</Field>
        <Field label="To">{({ id }) => <Input id={id} className="min-w-0" type="date" value={to} min={from || undefined} onChange={(e) => list.setFilter('to', e.target.value)} />}</Field>
        {list.activeFilterCount > 0 && (
          <Button className="col-span-2 justify-self-start lg:col-span-1" onClick={list.clearFilters}>
            Clear filters
          </Button>
        )}
      </div>
      <DataTable columns={columns} query={query} list={list} rowKey={(run) => run.id} caption="Recent job runs" empty={{ title: 'No job runs yet' }} />
      {selected && (
        <Dialog
          open
          onOpenChange={(open) => !open && setSelected(null)}
          title={selected.jobName}
          description={
            <>
              Job run started <DateText value={selected.startedAt} withTime /> ({TIME_ZONE}).
            </>
          }
        >
          <div className="mb-4">
            <StatusBadge value={selected.status} />
          </div>
          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <div>
              <dt className="text-xs text-fg-muted">Finished</dt>
              <dd>
                <DateText value={selected.finishedAt} withTime />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Trigger</dt>
              <dd>{selected.triggeredBy === 'SCHEDULE' ? 'Scheduled' : 'Manual'}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Processed</dt>
              <dd className="tnum">{formatNumber(selected.itemsProcessed)}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Created</dt>
              <dd className="tnum">{formatNumber(selected.itemsCreated)}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Skipped</dt>
              <dd className="tnum">{formatNumber(selected.itemsSkipped)}</dd>
            </div>
            {selected.asOf && (
              <div>
                <dt className="text-xs text-fg-muted">As-of date</dt>
                <dd>
                  <DateText value={selected.asOf.slice(0, 10)} />
                </dd>
              </div>
            )}
          </dl>
          {selected.error && (
            <div className="mt-4 rounded-control border border-danger-border bg-danger-bg p-3 text-[13px] text-danger-fg">
              <p className="font-semibold">Run error</p>
              <p className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap wrap-anywhere">{selected.error}</p>
            </div>
          )}
        </Dialog>
      )}
    </section>
  );
}
