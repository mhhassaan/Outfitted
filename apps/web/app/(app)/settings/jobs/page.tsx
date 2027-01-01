'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { Suspense, useRef, useState } from 'react';
import { DemoReset } from '@/components/operations/demo-reset';
import { JobHistory } from '@/components/operations/job-history';
import { ScheduledJobs } from '@/components/operations/scheduled-jobs';
import { Button, buttonVariants, Dialog, ErrorState, Field, Input, PageHeader, Skeleton, StatusBadge, Tabs, NoAccess } from '@/components/ui';
import { ApiError } from '@/lib/api/errors';
import { operationsApi, type ScheduledJob } from '@/lib/api/operations';
import { TIME_ZONE } from '@/lib/format';
import { useUrlState } from '@/lib/hooks/use-url-state';
import { can, useSession } from '@/lib/session';
import { plural } from '@/lib/utils';

const CLOSE_JOBS = new Set(['monthly-depreciation', 'year-end-snapshot']);

function RunJobDialog({ job, onClose }: { job: ScheduledJob; onClose: () => void }) {
  const [asOf, setAsOf] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: () => operationsApi.run(job.name, job.allowAsOf ? asOf || undefined : undefined),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['operations'] });
      if (job.name === 'audit-verify') void queryClient.invalidateQueries({ queryKey: ['audit', 'verify'] });
    },
  });
  const result = run.data;
  const requestId = run.error instanceof ApiError ? run.error.requestId : null;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !run.isPending && onClose()}
      title={`Run ${job.name}?`}
      description={`Start a manual run of ${job.name} and record the result in the job history.`}
      initialFocus={cancelRef}
      footer={
        <>
          <Button ref={cancelRef} onClick={onClose} disabled={run.isPending}>
            {result ? 'Done' : 'Cancel'}
          </Button>
          {!result && (
            <Button type="submit" form="run-job" variant="primary" loading={run.isPending}>
              Run now
            </Button>
          )}
        </>
      }
    >
      <form
        id="run-job"
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!run.isPending && !result) run.mutate();
        }}
      >
        {job.allowAsOf && !result && (
          <Field
            label="As-of date"
            hint={
              CLOSE_JOBS.has(job.name)
                ? `Optional. Leave blank to use the current date in ${TIME_ZONE}. For a past period end, the close is built from each asset's recorded history as of that day.`
                : `Optional. Leave blank to use the current date in ${TIME_ZONE}.`
            }
          >
            {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} disabled={run.isPending} />}
          </Field>
        )}
        {run.error && (
          <div role="alert" className="space-y-1 rounded-control bg-danger-bg p-3 text-[13px] text-danger-fg">
            <p>{run.error.message}</p>
            {requestId && (
              <p className="text-xs">
                Request id <code>{requestId}</code>
              </p>
            )}
          </div>
        )}
        {result && (
          <div role="status" className="flex flex-wrap items-center gap-2 rounded-control bg-surface-2 p-3 text-[13px]">
            <StatusBadge value={result.status} />
            <p>{plural(result.itemsProcessed, 'item')} processed</p>
          </div>
        )}
      </form>
    </Dialog>
  );
}

function JobsConsole() {
  const session = useSession();
  const allowed = can(session.me, 'jobs.run');
  const canReadStatus = can(session.me, 'settings.read');
  const isSystemAdmin = !!session.me?.roles.some((role) => role.code === 'SYSTEM_ADMIN');
  const [selected, setSelected] = useState<ScheduledJob | null>(null);
  const { get, set } = useUrlState();
  const tab = get('tab') === 'history' ? 'history' : 'schedule';
  const queryClient = useQueryClient();
  const jobs = useQuery({
    queryKey: ['operations', 'jobs'],
    queryFn: ({ signal }) => operationsApi.jobs(signal),
    enabled: allowed,
  });

  return (
    <>
      <PageHeader
        title="Jobs console"
        breadcrumbs={[{ label: 'Settings', href: '/settings' }, { label: 'Jobs console' }]}

        actions={
          <>
            {canReadStatus && (
              <Link className={buttonVariants()} href="/settings/status">
                System status
              </Link>
            )}
            {allowed && (
              <Button loading={jobs.isFetching} onClick={() => void queryClient.invalidateQueries({ queryKey: ['operations'] })} leftIcon={<RefreshCw className="size-3.5" aria-hidden />}>
                Refresh
              </Button>
            )}
            {isSystemAdmin && jobs.data?.some((job) => job.demoResetEnabled) && <DemoReset />}
          </>
        }
      />
      {session.error ? (
        <ErrorState error={session.error} onRetry={() => void session.refetch()} />
      ) : !session.isLoading && !allowed ? (
        <NoAccess />
      ) : (
        <Tabs
          value={tab}
          onValueChange={(value) => set({ tab: value === 'schedule' ? null : value })}
          items={[
            {
              value: 'schedule',
              label: 'Schedule',
              content: jobs.isError ? (
                <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
              ) : !jobs.data ? (
                <Skeleton className="h-48" aria-label="Loading scheduled jobs" aria-busy />
              ) : (
                <ScheduledJobs
                  jobs={jobs.data}
                  action={(job) => (
                    <Button size="sm" aria-label={`Run ${job.name} now`} onClick={() => setSelected(job)} leftIcon={<Play className="size-3" aria-hidden />}>
                      Run now
                    </Button>
                  )}
                />
              ),
            },
            { value: 'history', label: 'Run history', content: allowed && <JobHistory jobs={jobs.data ?? []} /> },
          ]}
        />
      )}
      {selected && <RunJobDialog job={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

export default function JobsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-48" aria-label="Loading jobs console" aria-busy />}>
      <JobsConsole />
    </Suspense>
  );
}
